'use client';

import { useState } from 'react';

// Copies a ready-made list (for example negative keywords) so it can be pasted into Google Ads by a person.
export default function CopyButton({ text, label = 'Copy', note }: { text: string; label?: string; note?: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    } catch {
      window.prompt('Copy this list:', text);
    }
  };
  return (
    <button type="button" onClick={copy} title={note}
      className="rounded-md border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:border-indigo-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600">
      {done ? 'Copied ✓' : label}
    </button>
  );
}
