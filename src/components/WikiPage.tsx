import { useEffect, useMemo, useRef, useState } from 'react';
import homeSource from '../../wiki/home.md?raw';
import apiSource from '../../wiki/api.md?raw';
import bomSource from '../../wiki/bom.md?raw';
import importSource from '../../wiki/import.md?raw';
import { GITHUB_REPO_URL } from '../lib/links';
import { BrandMark, GithubIcon } from './Icons';
import { Markdown } from './Markdown';

type WikiDocId = 'home' | 'api' | 'import' | 'bom';

interface WikiDocDef {
  id: WikiDocId;
  label: string;
  shortLabel: string;
  description: string;
  source: string;
}

const WIKI_DOCS: WikiDocDef[] = [
  {
    id: 'home',
    label: '使用指南',
    shortLabel: '指南',
    description: '账号注册、仓位状态、核心操作与快捷键',
    source: homeSource,
  },
  {
    id: 'api',
    label: 'API 文档',
    shortLabel: 'API',
    description: 'API Token 创建、Bearer 鉴权、/api/v1 接口与示例',
    source: apiSource,
  },
  {
    id: 'import',
    label: '导入功能说明',
    shortLabel: '导入',
    description: '支持格式、列识别规则、标红修正与覆盖策略',
    source: importSource,
  },
  {
    id: 'bom',
    label: 'BOM 扣减',
    shortLabel: 'BOM',
    description: '物料匹配、板数倍率与库存不足处理',
    source: bomSource,
  },
];

function readDocFromLocation(): WikiDocId {
  if (typeof window === 'undefined') return 'home';
  const raw = new URLSearchParams(window.location.search).get('doc');
  if (raw === 'bom' || raw === 'api' || raw === 'import' || raw === 'home') return raw;
  return 'home';
}

function wikiHref(doc: WikiDocId): string {
  return doc === 'home' ? '/wiki' : `/wiki?doc=${doc}`;
}

export function WikiPage() {
  const [doc, setDoc] = useState<WikiDocId>(() => readDocFromLocation());
  const mainRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const handlePopState = () => setDoc(readDocFromLocation());
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const current = useMemo(
    () => WIKI_DOCS.find((item) => item.id === doc) ?? WIKI_DOCS[0],
    [doc],
  );

  useEffect(() => {
    document.title = `${current.label} · THE IC Wiki`;
    mainRef.current?.scrollTo({ top: 0 });
  }, [current]);

  const selectDoc = (next: WikiDocId) => {
    if (next === doc) {
      mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setDoc(next);
    window.history.replaceState(null, '', wikiHref(next));
    mainRef.current?.scrollTo({ top: 0 });
  };

  return (
    <div className="wiki-page">
      <header className="wiki-header">
        <a className="wiki-brand" href="/" title="返回 THE IC 仓位库">
          <span className="wiki-brand-mark" aria-hidden="true">
            <BrandMark size={17} />
          </span>
          <span className="wiki-brand-text">
            <span className="wiki-brand-name">THE IC</span>
            <span className="wiki-brand-sub">Wiki · 文档</span>
          </span>
        </a>

        <nav className="wiki-tabs" aria-label="Wiki 文档目录">
          {WIKI_DOCS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`wiki-tab${item.id === doc ? ' is-active' : ''}`}
              aria-current={item.id === doc ? 'page' : undefined}
              onClick={() => selectDoc(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="wiki-header-actions">
          <a className="btn btn-sm wiki-back-btn" href="/">
            返回仓位库
          </a>
          <a
            className="icon-btn wiki-github"
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noreferrer"
            aria-label="GitHub 仓库"
            title="GitHub 仓库"
          >
            <GithubIcon size={17} />
          </a>
        </div>
      </header>

      <main className="wiki-main" ref={mainRef}>
        <div className="wiki-layout">
          <aside className="wiki-side" aria-label="Wiki 导航">
            <span className="wiki-side-label">文档</span>
            {WIKI_DOCS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`wiki-side-item${item.id === doc ? ' is-active' : ''}`}
                onClick={() => selectDoc(item.id)}
              >
                <span className="wiki-side-title">{item.label}</span>
                <span className="wiki-side-desc">{item.description}</span>
              </button>
            ))}
            <a
              className="wiki-side-item wiki-side-github"
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noreferrer"
            >
              <span className="wiki-side-title">
                <GithubIcon size={14} />
                GitHub 仓库
              </span>
              <span className="wiki-side-desc">查看源码、部署配置与版本发布</span>
            </a>
          </aside>

          <article className="wiki-article">
            <div className="wiki-crumb">
              <span>THE IC Wiki</span>
              <span aria-hidden="true">/</span>
              <span>{current.label}</span>
            </div>
            <Markdown source={current.source} />
          </article>
        </div>

        <footer className="wiki-foot">
          <span>THE IC · 10 × 10 元器件仓位库</span>
          <span className="wiki-foot-links">
            <a href="/">返回仓位库</a>
            <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer">
              GitHub
            </a>
          </span>
        </footer>
      </main>
    </div>
  );
}
