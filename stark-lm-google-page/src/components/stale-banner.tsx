// Warns when the Google data is old because the daily Google Ads script missed its runs.
const HOUR = 3600 * 1000;
const day = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

export default function StaleBanner({ receivedAt, script = 'STARK 2.0 – Quick sheet export' }: { receivedAt: string | null | undefined; script?: string }) {
  if (!receivedAt) return null;
  const hours = (Date.now() - Date.parse(receivedAt)) / HOUR;
  if (hours < 36) return null;
  const days = Math.floor(hours / 24);
  const red = hours >= 72;
  return (
    <div role="alert" className={`rounded-lg border p-3 text-sm ${red ? 'border-red-300 bg-red-50 text-red-900' : 'border-amber-300 bg-amber-50 text-amber-950'}`}>
      <b>⚠ Google data is {days} day{days === 1 ? '' : 's'} old.</b> The Google Ads script last sent data on {day(receivedAt)} IST, so the numbers
      below are from then. <b>Fix:</b> Google Ads → Tools → Bulk actions → Scripts → “{script}” → Run.
    </div>
  );
}
