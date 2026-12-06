import CaptureTokens from '../CaptureTokens';
import { PanelSection, SubPage } from '../PanelSection';

/** Settings › Capture shortcuts: tokens, the bookmarklet and the iOS Shortcuts guide. */
export default function CaptureShortcutsPage() {
  return (
    <SubPage title="Capture shortcuts">
      <PanelSection title="Capture from anywhere">
        <CaptureTokens />
      </PanelSection>
    </SubPage>
  );
}
