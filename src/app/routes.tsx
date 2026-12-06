import { Navigate, type RouteObject } from 'react-router';
import CalendarPage from '../features/calendar/CalendarPage';
import ImportPage from '../features/calendar/ImportPage';
import CapturePage from '../features/capture/CapturePage';
import SharePage from '../features/capture/SharePage';
import AskPage from '../features/ask/AskPage';
import InsightsPage from '../features/insights/InsightsPage';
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
import AppLayout from './AppLayout';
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
      {
        path: 'library/pages/:id',
        element: (
          <LabRoute lab="pages">
            <PageView />
          </LabRoute>
        ),
      },
      { path: 'library/topics', Component: TopicsPage },
      { path: 'library/topics/:id', Component: TopicView },
      {
        path: 'insights',
        element: (
          <LabRoute lab="insights">
            <InsightsPage />
          </LabRoute>
        ),
      },
      { path: 'settings/labs', Component: LabsPage },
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
