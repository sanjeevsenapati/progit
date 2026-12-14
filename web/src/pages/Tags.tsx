import React from 'react';
import { Releases } from './Releases';

interface TagsProps {
  owner: string;
  repo: string;
}

export const Tags: React.FC<TagsProps> = ({ owner, repo }) => {
  return <Releases owner={owner} repo={repo} initialTab="tags" />;
};
