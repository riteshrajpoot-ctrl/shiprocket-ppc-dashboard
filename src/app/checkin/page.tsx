// Where STARK sends anyone without today's approved check-in. The check-in pop-up (layout) opens here on its own.
export const dynamic = 'force-dynamic';

export default function CheckinPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-900 p-6">
      <p className="text-sm text-slate-300">Confirm who you are to open STARK…</p>
    </main>
  );
}
