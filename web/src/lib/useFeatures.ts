import { useCallback, useEffect, useState } from 'react';
import { api } from './api';

export interface PlatformFeatures {
  loaded: boolean;
  messagingEnabled: boolean;
  toolboxEnabled: boolean;
  toolboxDnsEnabled: boolean;
  disabledToolboxTools: string[];
  vaultEnabled: boolean;
  registryEnabled: boolean;
  artifactoryEnabled: boolean;
  pagesEnabled: boolean;
  formsEnabled: boolean;
  studioEnabled: boolean;
  sprintsEnabled: boolean;
  landingPageEnabled: boolean;
}

const DEFAULT_FEATURES: PlatformFeatures = {
  loaded: false,
  messagingEnabled: true,
  toolboxEnabled: true,
  toolboxDnsEnabled: true,
  disabledToolboxTools: [],
  vaultEnabled: true,
  registryEnabled: true,
  artifactoryEnabled: true,
  pagesEnabled: true,
  formsEnabled: true,
  studioEnabled: true,
  sprintsEnabled: true,
  landingPageEnabled: true,
};

export function usePlatformFeatures(): PlatformFeatures {
  const [features, setFeatures] = useState<PlatformFeatures>(DEFAULT_FEATURES);

  const refresh = useCallback(() => {
    api
      .getFeatures()
      .then(res => {
        setFeatures({
          loaded: true,
          messagingEnabled: res.messaging_enabled !== false,
          toolboxEnabled: res.toolbox_enabled !== false,
          toolboxDnsEnabled: res.toolbox_dns_enabled !== false,
          disabledToolboxTools: Array.isArray(res.disabled_toolbox_tools) ? res.disabled_toolbox_tools : [],
          vaultEnabled: res.vault_enabled !== false,
          registryEnabled: res.registry_enabled !== false,
          artifactoryEnabled: res.artifactory_enabled !== false,
          pagesEnabled: res.pages_enabled !== false,
          formsEnabled: res.forms_enabled !== false,
          studioEnabled: res.studio_enabled !== false,
          sprintsEnabled: res.sprints_enabled !== false,
          landingPageEnabled: res.landing_page_enabled !== false,
        });
      })
      .catch(() => {
        setFeatures(prev => ({ ...prev, loaded: true }));
      });
  }, []);

  useEffect(() => {
    refresh();
    const handler = () => refresh();
    window.addEventListener('progit:features-updated', handler);
    return () => window.removeEventListener('progit:features-updated', handler);
  }, [refresh]);

  return features;
}
