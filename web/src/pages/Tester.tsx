import { useEffect, useState, type FormEvent } from 'react';
import { api, type ExtractResult } from '../api.ts';
import { ArticleFrame, duration, MethodTag } from '../components/ui.tsx';
import { navigate } from '../router.tsx';

function ruleNameFor(url: string): string {
  try {
    return `${new URL(url).hostname.replace(/^www\./, '')}.txt`;
  } catch {
    return '';
  }
}

export function Tester() {
  const params = new URLSearchParams(location.search);
  const [url, setUrl] = useState(params.get('url') ?? '');
  const [rules, setRules] = useState('');
  const [useRules, setUseRules] = useState(false);
  const [result, setResult] = useState<ExtractResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const run = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!url.trim()) return;
    setBusy(true);
    setError(null);
    setSaved(null);
    history.replaceState(null, '', `/test?url=${encodeURIComponent(url.trim())}`);
    try {
      setResult(await api<ExtractResult>('/extract', { method: 'POST', json: { url: url.trim(), rules: useRules ? rules : undefined } }));
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (params.get('url')) void run();
    // Run once for a URL passed in from another page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadCurrentRule = async () => {
    const name = result?.ruleFiles[0];
    if (!name || !name.includes('/')) {
      setRules(`# Rule for ${ruleNameFor(url)}\nbody: //article\nstrip_id_or_class: related\n`);
      setUseRules(true);
      return;
    }
    const [source, file] = name.split('/');
    const rule = await api<{ body: string }>(`/rules/${source}/${file}`);
    setRules(rule.body);
    setUseRules(true);
  };

  const saveRule = async () => {
    const name = ruleNameFor(result?.finalUrl ?? url);
    await api(`/rules/custom/${name}`, { method: 'PUT', json: { body: rules } });
    setSaved(`Saved as custom rule ${name}. New fetches from this site use it.`);
  };

  return (
    <section className="page">
      <header className="page-head">
        <div>
          <h1>Test a page</h1>
          <p className="lede">See how one article is extracted, step by step. Edit a rule and test it before you save it.</p>
        </div>
      </header>

      <form className="url-form" onSubmit={run}>
        <label className="sr-only" htmlFor="test-url">
          Article address
        </label>
        <input id="test-url" type="url" required placeholder="https://example.com/2026/12/an-article" value={url} onChange={(e) => setUrl(e.target.value)} />
        <button type="submit" className="button button-primary" disabled={busy}>
          {busy ? 'Extracting…' : 'Extract'}
        </button>
      </form>

      <div className={useRules ? 'tester tester-split' : 'tester'}>
        {useRules && (
          <div className="rule-editor">
            <div className="rule-editor-head">
              <h2>Rule draft</h2>
              <button type="button" className="button button-quiet" onClick={() => setUseRules(false)}>
                Close editor
              </button>
            </div>
            <textarea spellCheck={false} value={rules} onChange={(e) => setRules(e.target.value)} aria-label="Site rule" rows={18} />
            <div className="actions">
              <button type="button" className="button" onClick={() => run()} disabled={busy}>
                Test draft
              </button>
              <button type="button" className="button button-primary" onClick={saveRule} disabled={!rules.trim()}>
                Save as custom rule
              </button>
            </div>
            {saved && (
              <p className="notice" role="status">
                {saved}{' '}
                <button type="button" className="linklike" onClick={() => navigate('/rules')}>
                  Open rules
                </button>
              </p>
            )}
            <p className="small muted">
              Uses the FiveFilters format: <code>body:</code>, <code>title:</code>, <code>strip:</code> take XPath. See the{' '}
              <a href="https://help.fivefilters.org/full-text-rss/site-patterns.html" target="_blank" rel="noreferrer">
                format reference
              </a>
              .
            </p>
          </div>
        )}

        <div className="tester-result">
          {error && <p className="alert">{error}</p>}
          {result && (
            <>
              <div className="result-head">
                <h2>{result.title ?? 'Untitled'}</h2>
                <dl className="facts">
                  <div>
                    <dt>Result</dt>
                    <dd>
                      <MethodTag method={result.method} />
                    </dd>
                  </div>
                  <div>
                    <dt>Words</dt>
                    <dd>{result.wordCount.toLocaleString()}</dd>
                  </div>
                  <div>
                    <dt>Pages</dt>
                    <dd>{result.pages}</dd>
                  </div>
                  <div>
                    <dt>Time</dt>
                    <dd>{duration(result.durationMs)}</dd>
                  </div>
                </dl>
              </div>
              <ol className="steps">
                {result.steps.map((step, i) => (
                  <li key={i} className={step.startsWith('Error') || step.includes('did not match') ? 'text-error' : undefined}>
                    {step}
                  </li>
                ))}
              </ol>
              {!useRules && (
                <button type="button" className="button" onClick={loadCurrentRule}>
                  {result.ruleFiles.length ? 'Edit this site’s rule' : 'Write a rule for this site'}
                </button>
              )}
              {result.content ? <ArticleFrame html={result.content} title="Extracted article" /> : <p className="alert">{result.error ?? 'No content found.'}</p>}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
