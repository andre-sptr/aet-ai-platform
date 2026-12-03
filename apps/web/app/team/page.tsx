import type { Metadata } from 'next';
import { TeamCollection } from '../../components/PublicCollections';
import {
  TEAM_DESCRIPTION,
  buildPageMetadata,
  buildTeamJsonLd,
  serializeJsonLd,
} from '../../lib/metadata';
import { getPublicTeam } from '../../lib/public-data';

export const metadata: Metadata = buildPageMetadata({
  title: 'Tim AET',
  description: TEAM_DESCRIPTION,
  path: '/team/',
});

export default async function TeamPage() {
  const { ok, items } = await getPublicTeam();
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(buildTeamJsonLd(items)) }}
      />
      <TeamCollection initialData={ok ? items : undefined} />
    </>
  );
}
