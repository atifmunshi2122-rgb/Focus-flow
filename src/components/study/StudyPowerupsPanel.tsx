import React from 'react';
import { SnippetVaultCard } from './SnippetVaultCard.tsx';
import { PlaylistBookTrackerCard } from './PlaylistBookTrackerCard.tsx';
import { ClozeRecallCard } from './ClozeRecallCard.tsx';
import { ConceptMindMapCanvas } from './ConceptMindMapCanvas.tsx';
import { OfflineDocVaultCard } from '../vault/OfflineDocVaultCard.tsx';

export const StudyPowerupsPanel: React.FC = () => {
  return (
    <div className="space-y-6">
      <ClozeRecallCard />
      <ConceptMindMapCanvas />
      <PlaylistBookTrackerCard />
      <SnippetVaultCard />
      <OfflineDocVaultCard />
    </div>
  );
};
