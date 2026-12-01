import { Save } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { api, type FeedSummary } from '../api.ts';
import { useAction } from '../hooks.ts';
import { FILTER_HELP, FilterFields, OutputFields } from './FeedOptionsFields.tsx';

/**
 * Name, address, source, output and filters of one feed. `compact` stacks the sections for the
 * side panel on the Feeds page; the feed page lays them out in two columns.
 */
export function FeedSettings({
  feed,
  onSaved,
  compact = false,
}: {
  feed: FeedSummary;
  onSaved: () => void;
  compact?: boolean;
}) {
  const [name, setName] = useState(feed.name ?? '');
  const [slug, setSlug] = useState(feed.slug);
  const [url, setUrl] = useState(feed.url);
  const [options, setOptions] = useState(feed.options);
  const action = useAction();
  const uid = useId();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void action.run('save', async () => {
      await api(`/feeds/${feed.id}`, { method: 'PATCH', json: { name, slug, url, ...options } });
      onSaved();
      return slug === feed.slug ? 'Saved.' : `Saved. The feed is now at /f/${slug}, and /f/${feed.slug} keeps working.`;
    });
  };

  return (
    <form className={compact ? 'settings settings-compact' : 'settings'} onSubmit={submit}>
      <section className="settings-section" aria-labelledby={`${uid}-settings-feed`}>
        <div className="settings-intro">
          <h3 id={`${uid}-settings-feed`}>Feed</h3>
          <p>The name and address your reader sees, and the source they come from.</p>
        </div>
        <div className="form">
          <div className="field-row">
            <label className="field">
              <span className="field-label">Name</span>
              <input
                value={name}
                placeholder={feed.title ?? 'Uses the feed’s own title'}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Address</span>
              <span className="prefix-input">
                <span aria-hidden="true">/f/</span>
                <input
                  value={slug}
                  pattern="[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?"
                  onChange={(e) => setSlug(e.target.value.toLowerCase())}
                  aria-describedby={`${uid}-slug-help`}
                />
              </span>
            </label>
          </div>
          <span id={`${uid}-slug-help`} className="small muted">
            Address: lower-case letters, digits and dashes. After a change, the old address keeps working too.
          </span>
          <label className="field">
            <span className="field-label">Source feed</span>
            <input
              type="url"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              aria-describedby={`${uid}-source-help`}
            />
            <span id={`${uid}-source-help`} className="small muted">
              Change this when the site moves its feed. Your reader keeps the same address.
            </span>
          </label>
        </div>
      </section>

      <section className="settings-section" aria-labelledby={`${uid}-settings-output`}>
        <div className="settings-intro">
          <h3 id={`${uid}-settings-output`}>Output</h3>
          <p>How many items each fetch returns, and what happens to links and to articles without full text.</p>
        </div>
        <div className="form">
          <OutputFields value={options} onChange={setOptions} />
        </div>
      </section>

      <section className="settings-section" aria-labelledby={`${uid}-settings-filters`}>
        <div className="settings-intro">
          <h3 id={`${uid}-settings-filters`}>Filters</h3>
          <p>{FILTER_HELP} Filtered items are never fetched.</p>
        </div>
        <div className="form">
          <FilterFields value={options} onChange={setOptions} />
        </div>
      </section>

      <div className={compact ? 'drawer-footer' : 'settings-footer'}>
        <button type="submit" className="button button-primary" disabled={action.busy !== null}>
          <Save aria-hidden />
          {action.busy ? 'Saving…' : 'Save settings'}
        </button>
      </div>
    </form>
  );
}
