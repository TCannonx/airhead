import AiBudget from '../AiBudget';
import MemorySettings from '../MemorySettings';
import { PanelSection, SubPage } from '../PanelSection';

/** Settings › Airhead and AI: the monthly AI budget and what Airhead remembers about you. */
export default function AiSettingsPage() {
  return (
    <SubPage title="Airhead and AI">
      <PanelSection title="Monthly AI budget">
        <AiBudget />
      </PanelSection>
      <PanelSection title="Memory">
        <MemorySettings />
      </PanelSection>
    </SubPage>
  );
}
