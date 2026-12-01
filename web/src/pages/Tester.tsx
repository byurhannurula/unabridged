import { FilePen, FlaskConical, Save, ScanText } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, useAsync, type ExtractResult } from '../api.ts';
import { ArticleFrame, duration, Facts, MethodTag, Notice } from '../components/ui.tsx';
import { useAction } from '../hooks.ts';
import { useSearch } from '../router.tsx';

type Request = { url: string; rules?: string; run: number };

function ruleNameFor(url: string): string {
  try {
    return `${new URL(url).hostname.replace(/^www\./, '')}.txt`;
  } catch {
    return '';
  }
}

/** Steps can repeat, so key each by its text and how often that text has appeared so far. */
function withKeys(steps: string[]): { key: string; step: string }[] {
  const seen = new Map<string, number>();
  return steps.map((step) => {
    const count = (seen.get(step) ?? 0) + 1;
    seen.set(step, count);
    return { key: `${step}#${count}`, step };
  });
}

function isProblem(step: string): boolean {
  return step.startsWith('Error') || step.includes('did not match');
}

const STARTER_RULE = (name: string) => `# Rule for ${name}\nbody: //article\nstrip_id_or_class: related\n`;

export function Tester() {
  const initial = useSearch().get('url') ?? '';
  const [url, setUrl] = useState(initial);
  const [rules, setRules] = useState('');
  const [editing, setEditing] = useState(false);
  const [request, setRequest] = useState<Request | null>(initial ? { url: initial, run: 0 } : null);
  const save = useAction();

  const {
    data: result,
    error,
    loading,
  } = useAsync<ExtractResult>(request && JSON.stringify(request), () =>
    api<ExtractResult>('/extract', { method: 'POST', json: { url: request!.url, rules: request!.rules } }),
  );

  const run = (withRules: boolean) => {
    const target = url.trim();
    if (!target) return;
    history.replaceState(null, '', `/test?url=${encodeURIComponent(target)}`);
    setRequest({ url: target, rules: withRules ? rules : undefined, run: (request?.run ?? 0) + 1 });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    run(editing);
  };

  const openEditor = async () => {
    const file = result?.ruleFiles[0];
    if (file?.includes('/')) {
      const [source, name] = file.split('/');
      setRules((await api<{ body: string }>(`/rules/${source}/${name}`)).body);
    } else {
      setRules(STARTER_RULE(ruleNameFor(url)));
    }
    setEditing(true);
  };

  const saveRule = () =>
    save.run('save', async () => {
      const name = ruleNameFor(result?.finalUrl ?? url);
      await api(`/rules/custom/${name}`, { method: 'PUT', json: { body: rules } });
      return {
        text: `Saved as custom rule ${name}. New fetches from this site use it.`,
        link: { href: '/rules', label: 'Open rules' },
      };
    });

  return (
    <section className="page">
      <header className="page-head">
        <div>
          <h1>Test a page</h1>
          <p className="lede">
            See how one article is extracted, step by step. Edit a rule and test it before you save it.
          </p>
        </div>
      </header>

      <form className="url-form" onSubmit={submit}>
        <label className="sr-only" htmlFor="test-url">
          Article address
        </label>
        <input
          id="test-url"
          type="url"
          required
          placeholder="https://example.com/2026/12/an-article"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <button type="submit" className="button button-primary" disabled={loading}>
          <ScanText aria-hidden />
          {loading ? 'Extracting…' : 'Extract'}
        </button>
      </form>

      <div className={editing ? 'tester tester-split' : 'tester'}>
        {editing && (
          <div className="rule-editor">
            <div className="rule-editor-head">
              <h2>Rule draft</h2>
              <button type="button" className="button button-quiet" onClick={() => setEditing(false)}>
                Close editor
              </button>
            </div>
            <textarea
              spellCheck={false}
              value={rules}
              onChange={(e) => setRules(e.target.value)}
              aria-label="Site rule"
              rows={18}
            />
            <div className="actions">
              <button type="button" className="button" onClick={() => run(true)} disabled={loading}>
                <FlaskConical aria-hidden />
                Test draft
              </button>
              <button
                type="button"
                className="button button-primary"
                onClick={saveRule}
                disabled={!rules.trim() || save.busy !== null}
              >
                <Save aria-hidden />
                Save as custom rule
              </button>
            </div>
            <p className="small muted">
              Uses the FiveFilters format: <code>body:</code>, <code>title:</code> and <code>strip:</code> take XPath.
              See the{' '}
              <a href="https://help.fivefilters.org/full-text-rss/site-patterns.html" target="_blank" rel="noreferrer">
                format reference
              </a>
              .
            </p>
          </div>
        )}

        <div className="tester-result">
          <Notice tone="error">{error}</Notice>
          {result && (
            <>
              <div className="result-head">
                <h2>{result.title ?? 'Untitled'}</h2>
                <Facts
                  items={[
                    ['Result', <MethodTag key="m" method={result.method} />],
                    ['Words', result.wordCount.toLocaleString()],
                    ['Pages', result.pages],
                    ['Time', duration(result.durationMs)],
                  ]}
                />
              </div>
              <ol className="steps">
                {withKeys(result.steps).map(({ key, step }) => (
                  <li key={key} className={isProblem(step) ? 'text-error' : undefined}>
                    {step}
                  </li>
                ))}
              </ol>
              {!editing && (
                <button type="button" className="button" onClick={openEditor}>
                  <FilePen aria-hidden />
                  {result.ruleFiles.length ? 'Edit this site’s rule' : 'Write a rule for this site'}
                </button>
              )}
              {result.content ? (
                <ArticleFrame html={result.content} title="Extracted article" />
              ) : (
                <Notice tone="error">{result.error ?? 'No content found.'}</Notice>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
