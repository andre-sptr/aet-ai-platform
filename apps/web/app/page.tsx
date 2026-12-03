import type { Metadata } from 'next';
import HomeWorkspace from '../components/HomeWorkspace';
import {
  SITE_DESCRIPTION,
  SITE_TITLE,
  buildHomeJsonLd,
  buildPageMetadata,
  serializeJsonLd,
} from '../lib/metadata';

export const metadata: Metadata = buildPageMetadata({
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  path: '/',
  absoluteTitle: true,
});

export default function HomePage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(buildHomeJsonLd()) }}
      />
      <HomeWorkspace />
    </>
  );
}
