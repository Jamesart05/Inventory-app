'use client';

import { useEffect } from 'react';
import { initSync } from '@/lib/sync';

export default function SyncManager() {
  useEffect(() => initSync(), []);
  return null;
}
