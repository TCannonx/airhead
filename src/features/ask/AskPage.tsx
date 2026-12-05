import { Page } from '../../app/Page';
import AskPanel from '../library/AskPanel';

/** Ask tab: a question about everything saved. */
export default function AskPage() {
  return (
    <Page title="Ask">
      <AskPanel />
    </Page>
  );
}
