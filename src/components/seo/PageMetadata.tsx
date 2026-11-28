import React, { useEffect } from 'react';

export interface PageMetadataProps {
  title: string;
  description: string;
  canonicalPath?: string;
  jsonLd?: Record<string, unknown> | null;
}

export interface ComputedSeoMeta {
  fullTitle: string;
  description: string;
  canonicalUrl: string;
}

export function buildPageSeoMeta(
  title: string,
  description: string,
  canonicalPath?: string,
  origin = typeof window !== 'undefined' ? window.location.origin : 'https://localkhela.pages.dev'
): ComputedSeoMeta {
  const trimmedTitle = title.trim();
  const fullTitle = trimmedTitle.toLowerCase().includes('localkhela')
    ? trimmedTitle
    : `${trimmedTitle} | LocalKhela`;

  const cleanPath = canonicalPath
    ? canonicalPath.startsWith('/')
      ? canonicalPath
      : `/${canonicalPath}`
    : typeof window !== 'undefined'
    ? window.location.pathname
    : '/';

  const normalizedOrigin = origin.replace(/\/+$/, '');
  return {
    fullTitle,
    description: description.trim(),
    canonicalUrl: `${normalizedOrigin}${cleanPath}`,
  };
}

function upsertMetaTag(attrName: 'name' | 'property', attrValue: string, content: string) {
  if (typeof document === 'undefined') return;
  let el = document.querySelector(`meta[${attrName}="${attrValue}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

export const PageMetadata: React.FC<PageMetadataProps> = ({
  title,
  description,
  canonicalPath,
  jsonLd,
}) => {
  useEffect(() => {
    const meta = buildPageSeoMeta(title, description, canonicalPath);
    document.title = meta.fullTitle;

    upsertMetaTag('name', 'description', meta.description);
    upsertMetaTag('property', 'og:title', meta.fullTitle);
    upsertMetaTag('property', 'og:description', meta.description);
    upsertMetaTag('property', 'og:url', meta.canonicalUrl);
    upsertMetaTag('name', 'twitter:title', meta.fullTitle);
    upsertMetaTag('name', 'twitter:description', meta.description);

    let canonical = document.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }
    canonical.setAttribute('href', meta.canonicalUrl);

    const scriptId = 'localkhela-route-jsonld';
    const existingScript = document.getElementById(scriptId);
    if (jsonLd) {
      const script = existingScript ?? document.createElement('script');
      script.id = scriptId;
      script.setAttribute('type', 'application/ld+json');
      script.textContent = JSON.stringify(jsonLd);
      if (!existingScript) {
        document.head.appendChild(script);
      }
    } else if (existingScript) {
      existingScript.remove();
    }
  }, [title, description, canonicalPath, jsonLd]);

  return null;
};
