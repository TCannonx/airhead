import type { ReactNode } from 'react';
import { Page } from '../../app/Page';
import { Card } from '../../ui/Card';
import { Section } from '../../ui/GroupedList';
import CheckupPanel from '../settings/CheckupPanel';
import LocationInsights from './LocationInsights';
import AiUsage from './AiUsage';
import NotesHandled from './NotesHandled';
import PlanCosts from './PlanCosts';
import SuccessMeasures from './SuccessMeasures';
import WeeklyReview from './WeeklyReview';
import Patterns from './Patterns';
import { useLab } from '../../lib/labs';
import ScoutCards from '../today/ScoutCards';

/** A titled Insights block, named for screen readers by its title. */
function Block({
  title,
  card = true,
  children,
}: {
  title: string;
  card?: boolean;
  children: ReactNode;
}) {
  return (
    <Section title={title} label={title}>
      {card ? <Card>{children}</Card> : children}
    </Section>
  );
}

/**
 * Insights opens when any of the insights, weekly_review or plan_costs Labs is on, and shows only
 * the blocks whose Lab is on (Stage 2 final review, I2).
 */
export default function InsightsPage() {
  const insights = useLab('insights');
  const planCosts = useLab('plan_costs');
  const checkup = useLab('checkup');
  const review = useLab('weekly_review');
  const scout = useLab('scout');
  return (
    <Page title="Insights">
      {review && (
        <Block title="This week">
          <WeeklyReview />
        </Block>
      )}
      {scout && <ScoutCards />}
      {insights && (
        <>
          <Block title="Patterns">
            <Patterns />
          </Block>
          <Block title="Success measures" card={false}>
            <SuccessMeasures />
          </Block>
          <Block title="Notes handled" card={false}>
            <NotesHandled />
          </Block>
          <Block title="AI usage">
            <AiUsage />
          </Block>
        </>
      )}
      {planCosts && (
        <Block title="Planner costs">
          <PlanCosts />
        </Block>
      )}
      {checkup && (
        <Block title="Memory check-up">
          <CheckupPanel auto />
        </Block>
      )}
      {insights && (
        <Block title="Where I worked">
          <LocationInsights />
        </Block>
      )}
    </Page>
  );
}
