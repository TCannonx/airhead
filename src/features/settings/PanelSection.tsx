import type { ReactNode } from 'react';
import { Page } from '../../app/Page';
import { Card } from '../../ui/Card';
import { Section } from '../../ui/GroupedList';

/** A settings block whose content is a whole panel (not rows). */
export function PanelSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Section title={title}>
      <Card>{children}</Card>
    </Section>
  );
}

/** A settings sub-page: a Page with a back link to the Settings overview. */
export function SubPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Page title={title} back={{ to: '/settings', label: 'Settings' }}>
      {children}
    </Page>
  );
}
