import { Info } from 'lucide-react';
import { useResource, type Stats } from '../api.ts';

/** Warn when reader addresses come from this browser's address bar instead of PUBLIC_URL. */
export function PublicUrlNotice() {
  const { data } = useResource<Stats>('/stats');
  if (!data || data.links.fromConfig) return null;
  return (
    <p className="hint">
      <Info aria-hidden size={16} />
      <span>
        Feed addresses use the address in your browser: <code>{data.links.base}</code>. Set <code>PUBLIC_URL</code> to
        your real address, so every link here stays correct when you change domain or port.
      </span>
    </p>
  );
}
