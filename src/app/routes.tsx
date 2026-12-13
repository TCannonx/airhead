import { Navigate, type RouteObject } from 'react-router';
import CalendarPage from '../features/calendar/CalendarPage';
import ImportPage from '../features/calendar/ImportPage';
import CapturePage from '../features/capture/CapturePage';
import SharePage from '../features/capture/SharePage';
import AskPage from '../features/ask/AskPage';
import InsightsPage from '../features/insights/InsightsPage';
import AllItemsPage from '../features/library/AllItemsPage';
import FactsPage from '../features/library/FactsPage';
import FolderPage from '../features/library/FolderPage';
import ItemPage from '../features/library/ItemPage';
import LibraryPage from '../features/library/LibraryPage';
import ListsPage from '../features/library/ListsPage';
import PagesPage, { PageView } from '../features/library/PagesPage';
import TopicsPage, { TopicView } from '../features/library/TopicsPage';
import TrashPage from '../features/library/TrashPage';
import DoneByAirheadPage from '../features/suggestions/DoneByAirheadPage';
import SuggestionsPage from '../features/suggestions/SuggestionsPage';
import SettingsPage from '../features/settings/SettingsPage';
import TodayPage from '../features/today/TodayPage';
import WorkPage from '../features/leave/WorkPage';
import ReviewPage from '../features/review/ReviewPage';
import NotePage from '../features/notes/NotePage';
import WorkshopPage from '../features/workshop/WorkshopPage';
import DesignKitPage from '../ui/DesignKitPage';
import LabsPage from '../features/settings/LabsPage';
import AccountPage from '../features/settings/pages/AccountPage';
import AiSettingsPage from '../features/settings/pages/AiSettingsPage';
import CalendarsPage from '../features/settings/pages/CalendarsPage';
import CaptureShortcutsPage from '../features/settings/pages/CaptureShortcutsPage';
import DataPage from '../features/settings/pages/DataPage';
import FoldersSettingsPage from '../features/settings/pages/FoldersSettingsPage';
import NotificationsPage from '../features/settings/pages/NotificationsPage';
import WorkLeavePage from '../features/settings/pages/WorkLeavePage';
import AppLayout from './AppLayout';
import { INSIGHTS_LABS } from '../lib/labs';
import { LabRoute } from './LabRoute';

export const routes: RouteObject[] = [
  {
    path: '/',
    Component: AppLayout,
    children: [
      // Capture is the home screen.
      { index: true, element: <Navigate to="/capture" replace /> },
      { path: 'capture', Component: CapturePage },
      { path: 'share', Component: SharePage },
      { path: 'today', Component: TodayPage },
      { path: 'calendar', Component: CalendarPage },
      { path: 'calendar/import', Component: ImportPage },
      { path: 'ask', Component: AskPage },
      { path: 'suggestions', Component: SuggestionsPage },
      { path: 'suggestions/done', Component: DoneByAirheadPage },
      // Old notifications, bookmarks and shortcuts still land somewhere useful.
      { path: 'inbox', element: <Navigate to="/suggestions" replace /> },
      { path: 'library', Component: LibraryPage },
      { path: 'library/all', Component: AllItemsPage },
      { path: 'library/facts', Component: FactsPage },
      { path: 'library/folder/:id', Component: FolderPage },
      { path: 'library/item/:id', Component: ItemPage },
      { path: 'library/trash', Component: TrashPage },
      { path: 'library/lists', Component: ListsPage },
      {
        path: 'library/pages',
        element: (
          <LabRoute lab="pages">
            <PagesPage />
          </LabRoute>
        ),
      },
      // Person and topic pages stay core (spec §13); PageView sends the rest to Labs when off.
      { path: 'library/pages/:id', Component: PageView },
      { path: 'library/topics', Component: TopicsPage },
      { path: 'library/topics/:id', Component: TopicView },
      {
        path: 'insights',
        element: (
          <LabRoute lab={INSIGHTS_LABS}>
            <InsightsPage />
          </LabRoute>
        ),
      },
      { path: 'settings/labs', Component: LabsPage },
      { path: 'settings/account', Component: AccountPage },
      { path: 'settings/ai', Component: AiSettingsPage },
      { path: 'settings/folders', Component: FoldersSettingsPage },
      { path: 'settings/capture', Component: CaptureShortcutsPage },
      { path: 'settings/notifications', Component: NotificationsPage },
      { path: 'settings/calendars', Component: CalendarsPage },
      { path: 'settings/work', Component: WorkLeavePage },
      { path: 'settings/data', Component: DataPage },
      { path: 'settings', Component: SettingsPage },
      { path: 'work', Component: WorkPage },
      {
        path: 'review',
        element: (
          <LabRoute lab="weekly_review">
            <ReviewPage />
          </LabRoute>
        ),
      },
      { path: 'notes/:id', Component: NotePage },
      { path: 'workshop/:id', Component: WorkshopPage },
      // Hidden design kit (Settings → About → Design kit).
      { path: 'ui', Component: DesignKitPage },
      { path: '*', element: <Navigate to="/capture" replace /> },
    ],
  },
];
