import AiBudget from '../AiBudget';
import FilingSettings from '../FilingSettings';
import MemorySettings from '../MemorySettings';
import { PanelSection, SubPage } from '../PanelSection';

/** Settings › Airhead and AI: the monthly AI budget, filing and questions, and what Airhead remembers. */
export default function AiSettingsPage() {
  return (
    <SubPage title="Airhead and AI">
      <PanelSection title="Monthly AI budget">
        <AiBudget />
      </PanelSection>
      <FilingSettings />
      <PanelSection title="Memory">
        <MemorySettings />
      </PanelSection>
    </SubPage>
  );
}
