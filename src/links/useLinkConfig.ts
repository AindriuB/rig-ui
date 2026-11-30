import { useEffect, useState } from 'react';
import { defaultLinkConfig } from './defaults';
import { loadLinkConfig } from './load';
import type { LinkConfig } from './types';

export function useLinkConfig(): LinkConfig {
  const [config, setConfig] = useState<LinkConfig>(defaultLinkConfig);
  useEffect(() => {
    let live = true;
    void loadLinkConfig().then((c) => {
      if (live) setConfig(c);
    });
    return () => {
      live = false;
    };
  }, []);
  return config;
}
