import type { ExploreEntity } from '@gpm/model';
import { Link } from '@tanstack/react-router';
import { Fragment } from 'react';
import { resolveEntity } from './task-entities.js';

/** Like `Inline`, but a backticked name that is an entity of the snapshot links to its page; others stay plain code. */
export function LinkedInline({
  text,
  entities,
}: {
  text: string;
  entities: readonly ExploreEntity[];
}) {
  const parts = text.split(/`([^`]+)`/);
  return (
    <>
      {parts.map((part, i) => {
        if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
        const entity = resolveEntity(part.trim(), entities);
        return entity ? (
          <Link key={i} to="/explore" search={{ id: entity.id }}>
            <code>{part}</code>
          </Link>
        ) : (
          <code key={i}>{part}</code>
        );
      })}
    </>
  );
}
