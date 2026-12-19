import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type {
  CSSProperties,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';
import type { CategoryDef, Slot, StatusFilter } from '../types';
import { STATUS_META, STATUS_ORDER } from '../data/meta';
import {
  BASE_CELL,
  BASE_GAP,
  GRID_COLS,
  GRID_SIZE,
  LOD_TINY,
  MAX_FIT_ZOOM,
  MIN_ZOOM,
  clampZoom,
  getLod,
} from '../lib/canvas';
import { Cell } from './Cell';
import { CloseIcon, FitIcon, MinusIcon, PlusIcon } from './Icons';

export interface FocusOptions {
  minZoom?: number;
  zoom?: number;
  centerYRatio?: number;
  animate?: boolean;
  /**
   * free：按 centerYRatio 居中目标格（适合下拉搜索结果预览，可避开浮层）；
   * smart：尽量居中目标格，但画布大于视口时最多只留 24px 空白边缘（适合选中/入库后的取景）。
   */
  reveal?: 'free' | 'smart';
}

export interface CanvasHandle {
  focusPosition: (position: number, options?: FocusOptions) => void;
  fit: (animate?: boolean) => void;
  zoomTo100: () => void;
}

interface GridCanvasProps {
  slots: Slot[];
  categories: CategoryDef[];
  selectedPos: number | null;
  previewPos: number | null;
  statusFilter: StatusFilter;
  searching: boolean;
  suspended: boolean;
  busy: boolean;
  onSelect: (slot: Slot | null) => void;
  onEditRequest: (slot: Slot) => void;
  onFilterChange: (filter: StatusFilter) => void;
}

interface ViewState {
  zoom: number;
  tx: number;
  ty: number;
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  startTx: number;
  startTy: number;
  moved: boolean;
  onBackground: boolean;
}

interface ActivePointer {
  x: number;
  y: number;
}

interface PinchState {
  pointerIds: [number, number];
  startDist: number;
  startMidX: number;
  startMidY: number;
  startZoom: number;
  startTx: number;
  startTy: number;
}

function computeFit(w: number, h: number): ViewState {
  const padX = w <= 560 ? 10 : 26;
  const padTop = 22;
  const padBottom = 64;
  const availW = Math.max(80, w - padX * 2);
  const availH = Math.max(80, h - padTop - padBottom);
  const zoom = Math.min(
    MAX_FIT_ZOOM,
    Math.max(MIN_ZOOM, Math.min(availW / GRID_SIZE, availH / GRID_SIZE)),
  );
  const grid = GRID_SIZE * zoom;
  return {
    zoom,
    tx: (w - grid) / 2,
    ty: padTop + (availH - grid) / 2,
  };
}

function clampView(next: ViewState, w: number, h: number): ViewState {
  const zoom = clampZoom(next.zoom);
  const grid = GRID_SIZE * zoom;
  const margin = 84;
  const minTx = margin - grid;
  const maxTx = w - margin;
  const minTy = margin - grid;
  const maxTy = h - margin;
  return {
    zoom,
    tx: Math.min(maxTx, Math.max(minTx, next.tx)),
    ty: Math.min(maxTy, Math.max(minTy, next.ty)),
  };
}

export const GridCanvas = forwardRef<CanvasHandle, GridCanvasProps>(
  function GridCanvas(
    {
      slots,
      categories,
      selectedPos,
      previewPos,
      statusFilter,
      searching,
      suspended,
      busy,
      onSelect,
      onEditRequest,
      onFilterChange,
    },
    ref,
  ) {
    const viewportRef = useRef<HTMLDivElement | null>(null);
    const [view, setViewState] = useState<ViewState>({ zoom: 1, tx: 0, ty: 0 });
    const viewRef = useRef(view);
    const sizeRef = useRef({ w: 0, h: 0 });
    const [measured, setMeasured] = useState(false);
    const animRef = useRef<number | null>(null);
    const autoFitRef = useRef(true);
    const [panning, setPanning] = useState(false);
    const dragRef = useRef<DragState | null>(null);
    const activePointersRef = useRef<Map<number, ActivePointer>>(new Map());
    const pinchRef = useRef<PinchState | null>(null);
    const suppressClickRef = useRef(false);
    const suppressTimerRef = useRef<number | null>(null);

    const setView = useCallback((next: ViewState) => {
      viewRef.current = next;
      setViewState(next);
    }, []);

    const suppressClick = useCallback(() => {
      suppressClickRef.current = true;
      if (suppressTimerRef.current !== null) window.clearTimeout(suppressTimerRef.current);
      suppressTimerRef.current = window.setTimeout(() => {
        suppressClickRef.current = false;
        suppressTimerRef.current = null;
      }, 160);
    }, []);

    const cancelAnim = useCallback(() => {
      if (animRef.current !== null) {
        cancelAnimationFrame(animRef.current);
        animRef.current = null;
      }
    }, []);

    const animateTo = useCallback(
      (target: ViewState, duration = 340) => {
        cancelAnim();
        const start = viewRef.current;
        const startTime = performance.now();
        const tick = (now: number) => {
          const progress = Math.min(1, (now - startTime) / duration);
          const eased = 1 - Math.pow(1 - progress, 3);
          if (progress >= 1) {
            animRef.current = null;
            setView(target);
            return;
          }
          setView({
            zoom: start.zoom + (target.zoom - start.zoom) * eased,
            tx: start.tx + (target.tx - start.tx) * eased,
            ty: start.ty + (target.ty - start.ty) * eased,
          });
          animRef.current = requestAnimationFrame(tick);
        };
        animRef.current = requestAnimationFrame(tick);
      },
      [cancelAnim, setView],
    );

    const zoomAt = useCallback(
      (rawZoom: number, mx: number, my: number, animate = false) => {
        const { w, h } = sizeRef.current;
        if (w <= 0 || h <= 0) return;
        const current = viewRef.current;
        const zoom = clampZoom(rawZoom);
        if (Math.abs(zoom - current.zoom) < 0.0005) return;
        const ratio = zoom / current.zoom;
        const target = clampView(
          {
            zoom,
            tx: mx - (mx - current.tx) * ratio,
            ty: my - (my - current.ty) * ratio,
          },
          w,
          h,
        );
        autoFitRef.current = false;
        if (animate) {
          animateTo(target, 200);
        } else {
          cancelAnim();
          setView(target);
        }
      },
      [animateTo, cancelAnim, setView],
    );

    const zoomBy = useCallback(
      (factor: number) => {
        const { w, h } = sizeRef.current;
        if (w <= 0 || h <= 0) return;
        zoomAt(viewRef.current.zoom * factor, w / 2, h / 2, true);
      },
      [zoomAt],
    );

    const fitNow = useCallback(
      (animate = false) => {
        const { w, h } = sizeRef.current;
        if (w <= 0 || h <= 0) return;
        const target = computeFit(w, h);
        autoFitRef.current = true;
        if (animate) {
          animateTo(target, 300);
        } else {
          cancelAnim();
          setView(target);
        }
      },
      [animateTo, cancelAnim, setView],
    );

    const zoomTo100 = useCallback(() => {
      const { w, h } = sizeRef.current;
      if (w <= 0 || h <= 0) return;
      const current = viewRef.current;
      const ratio = 1 / current.zoom;
      const target = clampView(
        {
          zoom: 1,
          tx: w / 2 - (w / 2 - current.tx) * ratio,
          ty: h / 2 - (h / 2 - current.ty) * ratio,
        },
        w,
        h,
      );
      autoFitRef.current = false;
      animateTo(target, 240);
    }, [animateTo]);

    useImperativeHandle(
      ref,
      () => ({
        focusPosition(position, options = {}) {
          const { w, h } = sizeRef.current;
          if (w <= 0 || h <= 0) return;
          const current = viewRef.current;
          const targetZoom = clampZoom(
            options.zoom ?? Math.max(current.zoom, options.minZoom ?? 1.22),
          );
          const ratioY = options.centerYRatio ?? 0.52;
          const row = Math.floor((position - 1) / GRID_COLS);
          const col = (position - 1) % GRID_COLS;
          const step = BASE_CELL + BASE_GAP;
          const cx = col * step + BASE_CELL / 2;
          const cy = row * step + BASE_CELL / 2;
          const grid = GRID_SIZE * targetZoom;
          const desiredTx = w / 2 - cx * targetZoom;
          const desiredTy = h * ratioY - cy * targetZoom;
          let target: ViewState;
          if (options.reveal === 'smart') {
            const edge = 24;
            const tx =
              grid <= w
                ? (w - grid) / 2
                : Math.min(edge, Math.max(w - grid - edge, desiredTx));
            const ty =
              grid <= h
                ? (h - grid) / 2
                : Math.min(edge, Math.max(h - grid - edge, desiredTy));
            target = { zoom: targetZoom, tx, ty };
          } else {
            target = clampView(
              { zoom: targetZoom, tx: desiredTx, ty: desiredTy },
              w,
              h,
            );
          }
          autoFitRef.current = false;
          if (options.animate === false) {
            cancelAnim();
            setView(target);
          } else {
            animateTo(target, 360);
          }
        },
        fit(animate = true) {
          fitNow(animate);
        },
        zoomTo100,
      }),
      [animateTo, cancelAnim, fitNow, setView, zoomTo100],
    );

    // 测量视口并保持「适应窗口」；用户手动操作后不再自动 fit，仅在尺寸变化时夹紧平移范围。
    useLayoutEffect(() => {
      const el = viewportRef.current;
      if (!el) return;

      const measure = () => {
        const rect = el.getBoundingClientRect();
        const w = Math.round(rect.width);
        const h = Math.round(rect.height);
        if (w <= 0 || h <= 0) return;
        const prev = sizeRef.current;
        if (prev.w === w && prev.h === h) return;
        sizeRef.current = { w, h };
        setMeasured(true);
        cancelAnim();
        if (autoFitRef.current) {
          setView(computeFit(w, h));
        } else {
          setView(clampView(viewRef.current, w, h));
        }
      };

      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      return () => observer.disconnect();
    }, [cancelAnim, setView]);

    useEffect(
      () => () => {
        if (animRef.current !== null) cancelAnimationFrame(animRef.current);
        if (suppressTimerRef.current !== null) window.clearTimeout(suppressTimerRef.current);
      },
      [],
    );

    // 滚轮缩放：以鼠标所在位置为锚点。使用非 passive 监听以便阻止页面滚动。
    useEffect(() => {
      const el = viewportRef.current;
      if (!el) return;

      const handleWheel = (event: WheelEvent) => {
        if (suspended || busy) return;
        event.preventDefault();
        const rect = el.getBoundingClientRect();
        const mx = event.clientX - rect.left;
        const my = event.clientY - rect.top;
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1;
        const delta = Math.max(-260, Math.min(260, event.deltaY * unit));
        if (delta === 0) return;
        const factor = Math.exp(-delta * 0.0016);
        zoomAt(viewRef.current.zoom * factor, mx, my);
      };

      el.addEventListener('wheel', handleWheel, { passive: false });
      return () => el.removeEventListener('wheel', handleWheel);
    }, [busy, suspended, zoomAt]);

    // 键盘缩放：+ / - / 0（适应） / 1（100%）
    useEffect(() => {
      const handleKeyDown = (event: KeyboardEvent) => {
        if (suspended || busy || event.defaultPrevented) return;
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const target = event.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
        ) {
          return;
        }
        if (event.key === '+' || event.key === '=') {
          event.preventDefault();
          zoomBy(1.2);
        } else if (event.key === '-' || event.key === '_') {
          event.preventDefault();
          zoomBy(1 / 1.2);
        } else if (event.key === '0') {
          event.preventDefault();
          fitNow(true);
        } else if (event.key === '1') {
          event.preventDefault();
          zoomTo100();
        }
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }, [busy, fitNow, suspended, zoomBy, zoomTo100]);

    // 阻止 iOS Safari 把画布上的双指手势当作页面缩放处理
    useEffect(() => {
      const el = viewportRef.current;
      if (!el) return;
      const prevent = (event: Event) => event.preventDefault();
      el.addEventListener('gesturestart', prevent, { passive: false });
      el.addEventListener('gesturechange', prevent, { passive: false });
      return () => {
        el.removeEventListener('gesturestart', prevent);
        el.removeEventListener('gesturechange', prevent);
      };
    }, []);

    const endDrag = useCallback(
      (pointerId: number, cancelled: boolean) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== pointerId) return;
        dragRef.current = null;
        setPanning(false);

        if (drag.moved) {
          suppressClick();
        } else if (!cancelled && drag.onBackground) {
          onSelect(null);
        }

        const el = viewportRef.current;
        if (el && typeof el.hasPointerCapture === 'function' && el.hasPointerCapture(pointerId)) {
          try {
            el.releasePointerCapture(pointerId);
          } catch {
            /* ignore */
          }
        }
      },
      [onSelect, suppressClick],
    );

    const endPinch = useCallback(() => {
      pinchRef.current = null;
      suppressClick();
    }, [suppressClick]);

    const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
      if (suspended || busy) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      const target = event.target as HTMLElement;
      if (target.closest('[data-no-pan]')) return;

      const active = activePointersRef.current;
      active.set(event.pointerId, { x: event.clientX, y: event.clientY });

      if (active.size === 2) {
        cancelAnim();
        dragRef.current = null;
        setPanning(false);
        const ids = Array.from(active.keys()) as [number, number];
        const first = active.get(ids[0]);
        const second = active.get(ids[1]);
        const rect = viewportRef.current?.getBoundingClientRect();
        if (!first || !second || !rect) return;
        const dist = Math.hypot(second.x - first.x, second.y - first.y);
        if (dist <= 0) return;
        const current = viewRef.current;
        pinchRef.current = {
          pointerIds: ids,
          startDist: dist,
          startMidX: (first.x + second.x) / 2 - rect.left,
          startMidY: (first.y + second.y) / 2 - rect.top,
          startZoom: current.zoom,
          startTx: current.tx,
          startTy: current.ty,
        };
        autoFitRef.current = false;
        for (const id of ids) {
          try {
            viewportRef.current?.setPointerCapture(id);
          } catch {
            /* ignore */
          }
        }
        return;
      }

      if (active.size > 2) return;

      cancelAnim();
      dragRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startTx: viewRef.current.tx,
        startTy: viewRef.current.ty,
        moved: false,
        onBackground: !target.closest('.cell'),
      };
    };

    const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
      const active = activePointersRef.current;
      if (active.has(event.pointerId)) {
        active.set(event.pointerId, { x: event.clientX, y: event.clientY });
      }

      const pinch = pinchRef.current;
      if (pinch) {
        const first = active.get(pinch.pointerIds[0]);
        const second = active.get(pinch.pointerIds[1]);
        const rect = viewportRef.current?.getBoundingClientRect();
        const { w, h } = sizeRef.current;
        if (!first || !second || !rect || w <= 0 || h <= 0) return;
        const dist = Math.hypot(second.x - first.x, second.y - first.y);
        if (dist <= 0) return;
        const midX = (first.x + second.x) / 2 - rect.left;
        const midY = (first.y + second.y) / 2 - rect.top;
        const zoom = clampZoom(pinch.startZoom * (dist / pinch.startDist));
        const worldX = (pinch.startMidX - pinch.startTx) / pinch.startZoom;
        const worldY = (pinch.startMidY - pinch.startTy) / pinch.startZoom;
        cancelAnim();
        setView(
          clampView(
            {
              zoom,
              tx: midX - worldX * zoom,
              ty: midY - worldY * zoom,
            },
            w,
            h,
          ),
        );
        return;
      }

      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;

      if (!drag.moved) {
        if (Math.hypot(dx, dy) < 5) return;
        drag.moved = true;
        autoFitRef.current = false;
        cancelAnim();
        setPanning(true);
        try {
          viewportRef.current?.setPointerCapture(event.pointerId);
        } catch {
          /* ignore */
        }
      }

      const { w, h } = sizeRef.current;
      if (w <= 0 || h <= 0) return;
      setView(
        clampView(
          {
            zoom: viewRef.current.zoom,
            tx: drag.startTx + dx,
            ty: drag.startTy + dy,
          },
          w,
          h,
        ),
      );
    };

    const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
      activePointersRef.current.delete(event.pointerId);
      const pinch = pinchRef.current;
      if (pinch) {
        if (
          !activePointersRef.current.has(pinch.pointerIds[0]) ||
          !activePointersRef.current.has(pinch.pointerIds[1])
        ) {
          endPinch();
        }
        return;
      }
      endDrag(event.pointerId, false);
    };

    const handlePointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
      activePointersRef.current.delete(event.pointerId);
      const pinch = pinchRef.current;
      if (pinch) {
        if (
          !activePointersRef.current.has(pinch.pointerIds[0]) ||
          !activePointersRef.current.has(pinch.pointerIds[1])
        ) {
          endPinch();
        }
        return;
      }
      endDrag(event.pointerId, true);
    };

    const handlePointerLeave = (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (drag && drag.pointerId === event.pointerId && !drag.moved) {
        dragRef.current = null;
        activePointersRef.current.delete(event.pointerId);
      }
    };

    const handleClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
      if (suppressClickRef.current) {
        event.preventDefault();
        event.stopPropagation();
        suppressClickRef.current = false;
      }
    };

    const zoom = view.zoom;
    const lod = getLod(zoom);
    const tiny = zoom < LOD_TINY;
    const gridStyle = {
      '--cell-size': `${BASE_CELL * zoom}px`,
      '--cell-gap': `${BASE_GAP * zoom}px`,
      transform: `translate3d(${view.tx}px, ${view.ty}px, 0)`,
    } as CSSProperties;

    const filterCount =
      statusFilter === 'all'
        ? 0
        : slots.filter((slot) => slot.status === statusFilter).length;

    return (
      <div
        ref={viewportRef}
        className={`canvas-viewport${panning ? ' is-panning' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={handlePointerLeave}
        onClickCapture={handleClickCapture}
        role="region"
        aria-label="10 × 10 仓位画布：滚轮或双指缩放，拖拽平移"
        aria-busy={busy}
      >
        <div className="grid-world" style={gridStyle} data-ready={measured ? 'true' : 'false'}>
          {slots.map((slot) => (
            <Cell
              key={slot.position}
              slot={slot}
              categories={categories}
              lod={lod}
              tiny={tiny}
              selected={slot.position === selectedPos}
              preview={slot.position === previewPos}
              dimmed={
                statusFilter !== 'all' &&
                !searching &&
                slot.status !== statusFilter &&
                slot.position !== selectedPos &&
                slot.position !== previewPos
              }
              onSelect={onSelect}
              onDoubleClick={onEditRequest}
            />
          ))}
        </div>

        {statusFilter !== 'all' && (
          <div className="canvas-chip-row">
            <span className="filter-chip" data-status={statusFilter}>
              <i className="filter-chip-dot" />
              仅显示 {STATUS_META[statusFilter].label} · {filterCount}
              <button
                type="button"
                onClick={() => onFilterChange('all')}
                aria-label="清除状态筛选"
                title="清除筛选"
              >
                <CloseIcon size={12} />
              </button>
            </span>
          </div>
        )}

        <div
          className="zoom-bar"
          data-no-pan
          onPointerDown={(event) => event.stopPropagation()}
          role="group"
          aria-label="画布缩放"
        >
          <button
            type="button"
            className="zoom-btn"
            onClick={() => zoomBy(1 / 1.22)}
            aria-label="缩小画布"
            title="缩小 (-)"
          >
            <MinusIcon size={15} />
          </button>
          <button
            type="button"
            className="zoom-pct"
            onClick={zoomTo100}
            title="恢复 100% 缩放 (1)"
            aria-label={`当前缩放 ${Math.round(zoom * 100)}%，点击恢复 100%`}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="zoom-btn"
            onClick={() => zoomBy(1.22)}
            aria-label="放大画布"
            title="放大 (+)"
          >
            <PlusIcon size={15} />
          </button>
          <span className="zoom-divider" aria-hidden="true" />
          <button
            type="button"
            className="zoom-btn zoom-fit"
            onClick={() => fitNow(true)}
            aria-label="适应窗口"
            title="适应窗口 (0)"
          >
            <FitIcon size={14} />
            <span>适应</span>
          </button>
        </div>

        <div className="canvas-legend" aria-hidden="true">
          {STATUS_ORDER.map((status) => (
            <span className="legend-item" key={status}>
              <i className="legend-dot" data-status={status} />
              {STATUS_META[status].label}
            </span>
          ))}
        </div>

        {busy && (
          <div className="canvas-busy" role="status">
            <span className="spinner" aria-hidden="true" />
            正在切换存储集…
          </div>
        )}
      </div>
    );
  },
);
