import React, { Suspense, lazy, useEffect, useState } from 'react';
import { useAuth } from './lib/theme';
import { usePlatformFeatures } from './lib/useFeatures';
import { Navbar } from './components/Navbar';
import { Landing } from './pages/Landing';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { GlobalDialogProvider } from './components/ModalDialog';
import { initLinkInterceptor, navigate, onNavigate, onProgress } from './lib/router';

function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    const retryKey = 'progit_chunk_reload';
    try {
      const mod = await importer();
      sessionStorage.removeItem(retryKey);
      return mod;
    } catch (err) {
      if (!sessionStorage.getItem(retryKey)) {
        sessionStorage.setItem(retryKey, '1');
        window.location.reload();
      }
      throw err;
    }
  });
}

const lazyNamed = <K extends string, M extends Record<K, React.ComponentType<any>>>(
  loader: () => Promise<M>,
  name: K
) => lazyWithRetry(() => loader().then(m => ({ default: m[name] })));

const Register = lazyNamed(() => import('./pages/Register'), 'Register');
const ForgotPassword = lazyNamed(() => import('./pages/ForgotPassword'), 'ForgotPassword');
const Explore = lazyNamed(() => import('./pages/Explore'), 'Explore');
const NewRepo = lazyNamed(() => import('./pages/NewRepo'), 'NewRepo');
const RepoCode = lazyNamed(() => import('./pages/RepoCode'), 'RepoCode');
const FileView = lazyNamed(() => import('./pages/FileView'), 'FileView');
const FileEditor = lazyNamed(() => import('./pages/FileEditor'), 'FileEditor');
const UploadFiles = lazyNamed(() => import('./pages/UploadFiles'), 'UploadFiles');
const Commits = lazyNamed(() => import('./pages/Commits'), 'Commits');
const CommitDetail = lazyNamed(() => import('./pages/CommitDetail'), 'CommitDetail');
const Branches = lazyNamed(() => import('./pages/Branches'), 'Branches');
const Tags = lazyNamed(() => import('./pages/Tags'), 'Tags');
const Releases = lazyNamed(() => import('./pages/Releases'), 'Releases');
const IssuesList = lazyNamed(() => import('./pages/IssuesList'), 'IssuesList');
const NewIssue = lazyNamed(() => import('./pages/NewIssue'), 'NewIssue');
const IssueDetail = lazyNamed(() => import('./pages/IssueDetail'), 'IssueDetail');
const PullsList = lazyNamed(() => import('./pages/PullsList'), 'PullsList');
const CompareBranches = lazyNamed(() => import('./pages/CompareBranches'), 'CompareBranches');
const PullDetail = lazyNamed(() => import('./pages/PullDetail'), 'PullDetail');
const Actions = lazyNamed(() => import('./pages/Actions'), 'Actions');
const Packages = lazyNamed(() => import('./pages/Packages'), 'Packages');
const UserSettings = lazyNamed(() => import('./pages/UserSettings'), 'UserSettings');
const RepoSettings = lazyNamed(() => import('./pages/RepoSettings'), 'RepoSettings');
const Wiki = lazyNamed(() => import('./pages/Wiki'), 'Wiki');
const PagesSettings = lazyNamed(() => import('./pages/PagesSettings'), 'PagesSettings');
const AdminDashboard = lazyNamed(() => import('./pages/AdminDashboard'), 'AdminDashboard');
const UserProfile = lazyNamed(() => import('./pages/UserProfile'), 'UserProfile');
const Install = lazyNamed(() => import('./pages/Install'), 'Install');
const ProjectsList = lazyNamed(() => import('./pages/ProjectsList'), 'ProjectsList');
const ProjectBoard = lazyNamed(() => import('./pages/ProjectBoard'), 'ProjectBoard');
const NewOrg = lazyNamed(() => import('./pages/NewOrg'), 'NewOrg');
const OrgView = lazyNamed(() => import('./pages/OrgView'), 'OrgView');
const Messages = lazyNamed(() => import('./pages/Messages'), 'Messages');
const ImportRepo = lazyNamed(() => import('./pages/ImportRepo'), 'ImportRepo');
const FormsWorkspace = lazyNamed(() => import('./pages/FormsWorkspace'), 'FormsWorkspace');
const PublicForm = lazyNamed(() => import('./pages/PublicForm'), 'PublicForm');
const StudioWorkspace = lazyNamed(() => import('./pages/StudioWorkspace'), 'StudioWorkspace');
const PublicStudioView = lazyNamed(() => import('./pages/PublicStudioView'), 'PublicStudioView');

class RouteErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(err: Error) {
    return { hasError: true, message: err?.message || 'Failed to load page' };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="py-24 px-4 text-center space-y-3">
          <p className="text-sm font-semibold text-gray-700 dark:text-gray-200">
            Unable to load this view ({this.state.message})
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
          >
            Reload Page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const Toolbox = lazyWithRetry(() => import('./pages/Toolbox'));
const BookmarksPage = lazyWithRetry(() => import('./pages/BookmarksPage'));
const VaultPage = lazyWithRetry(() => import('./pages/VaultPage'));
const SprintsPage = lazyWithRetry(() => import('./pages/SprintsPage'));
const SprintsHubPage = lazyWithRetry(() => import('./pages/SprintsHubPage'));

export const App: React.FC = () => {
  const { user, loading } = useAuth();
  const features = usePlatformFeatures();
  const [currentPath, setCurrentPath] = useState(window.location.pathname);
  const [currentSearch, setCurrentSearch] = useState(window.location.search);
  const [isNavigating, setIsNavigating] = useState(false);

  useEffect(() => {
    initLinkInterceptor();

    const onLocationChange = () => {
      setCurrentPath(window.location.pathname);
      setCurrentSearch(window.location.search);
    };

    window.addEventListener('popstate', onLocationChange);
    const unsubNavigate = onNavigate((path, search) => {
      setCurrentPath(path);
      setCurrentSearch(search);
    });
    const unsubProgress = onProgress(active => {
      setIsNavigating(active);
    });

    return () => {
      window.removeEventListener('popstate', onLocationChange);
      unsubNavigate();
      unsubProgress();
    };
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-dark-bg text-gray-400">
        <div className="flex flex-col items-center space-y-3">
          <div className="w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-xs font-semibold">Connecting to ProGit...</p>
        </div>
      </div>
    );
  }

  const renderRoute = () => {
    const path = currentPath;

    if (path === '/') {
      if (user) return <Dashboard />;
      if (!features.loaded) {
        return (
          <div className="py-24 flex flex-col items-center justify-center text-gray-400 space-y-3">
            <div className="w-6 h-6 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin"></div>
          </div>
        );
      }
      return features.landingPageEnabled ? <Landing /> : <Login />;
    }
    if (path === '/login') return <Login />;
    if (path === '/register') return <Register />;
    if (path === '/forgot-password') return <ForgotPassword />;
    if (path === '/dashboard') return <Dashboard />;
    if (path === '/explore') return <Explore key={currentPath + currentSearch} />;
    if (path === '/packages') return <Packages key={currentPath + currentSearch} />;
    if (path === '/new/import' || path === '/import') return <ImportRepo key={currentPath + currentSearch} />;
    if (path === '/new') return <NewRepo key={currentPath + currentSearch} />;
    if (path === '/settings') return <UserSettings />;
    if (path === '/messages') return <Messages key={currentPath + currentSearch} />;
    if (path === '/admin') return <AdminDashboard />;
    if (path === '/install') return <Install />;
    if (path === '/bookmarks' || path.startsWith('/bookmarks/')) {
      return <BookmarksPage key={currentPath} currentUser={user} onNavigate={navigate} />;
    }
    if (path === '/vault' || path.startsWith('/vault/')) {
      return <VaultPage key={currentPath} currentUser={user} onNavigate={navigate} />;
    }
    if (path === '/sprints' || path.startsWith('/sprints/')) {
      const segs = path.split('/').filter(Boolean);
      const initialOrg = segs[1] ? decodeURIComponent(segs[1]) : '';
      return <SprintsHubPage key={currentPath} currentUser={user} initialOrg={initialOrg} onNavigate={navigate} />;
    }
    if (path === '/forms') {
      return <FormsWorkspace key={currentPath + currentSearch} />;
    }
    if (path.startsWith('/forms/')) {
      const formSegs = path.split('/').filter(Boolean);
      if (formSegs.length >= 3) {
        const view = formSegs[3] === 'responses' ? 'responses' : 'builder';
        return (
          <FormsWorkspace
            key={currentPath}
            initialOwner={formSegs[1]}
            initialSlug={formSegs[2]}
            initialView={view}
          />
        );
      }
      return <FormsWorkspace key={currentPath} />;
    }
    if (path.startsWith('/f/')) {
      const fSegs = path.split('/').filter(Boolean);
      if (fSegs.length >= 3) {
        return <PublicForm key={currentPath} owner={fSegs[1]} slug={fSegs[2]} />;
      }
    }
    if (path === '/studio') {
      return <StudioWorkspace key={currentPath + currentSearch} />;
    }
    if (path.startsWith('/studio/')) {
      const sSegs = path.split('/').filter(Boolean);
      if (sSegs.length >= 3) {
        return <StudioWorkspace key={currentPath} initialOwner={sSegs[1]} initialSlug={sSegs[2]} />;
      }
      return <StudioWorkspace key={currentPath} />;
    }
    if (path.startsWith('/s/')) {
      const sSegs = path.split('/').filter(Boolean);
      if (sSegs.length >= 3) {
        return <PublicStudioView key={currentPath} owner={sSegs[1]} slug={sSegs[2]} />;
      }
    }
    if (path === '/toolbox' || path.startsWith('/toolbox/')) {
      const toolId = path.startsWith('/toolbox/') ? decodeURIComponent(path.slice('/toolbox/'.length).split('/')[0] || '') : undefined;
      return (
        <RouteErrorBoundary>
          <Suspense
            fallback={
              <div className="py-24 flex flex-col items-center justify-center text-gray-400 space-y-3">
                <div className="w-7 h-7 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
                <p className="text-xs font-semibold">Loading Developer Toolbox...</p>
              </div>
            }
          >
            <Toolbox toolId={toolId || undefined} />
          </Suspense>
        </RouteErrorBoundary>
      );
    }
    if (path === '/org/new') return <NewOrg />;

    // Organization View: /org/:orgname or /orgs/:orgname
    if (path.startsWith('/org/') || path.startsWith('/orgs/')) {
      const orgSegs = path.split('/').filter(Boolean);
      const orgName = orgSegs[1];
      if (orgSegs[2] === 'sprints') {
        return <SprintsPage org={orgName} />;
      }
      return <OrgView orgName={orgName} />;
    }

    // User Profile: /user/:username
    if (path.startsWith('/user/')) {
      const username = path.split('/')[2];
      return <UserProfile username={username} />;
    }

    // ProGit Pages static hosting passthrough
    if (path.startsWith('/pages/')) {
      window.location.reload();
      return null;
    }

    // Repository Routes: /:owner/:repo/...
    const segments = path.split('/').filter(Boolean);
    if (segments.length >= 2) {
      const owner = segments[0];
      const repo = segments[1];

      // Exact repo root: /:owner/:repo
      if (segments.length === 2) {
        return <RepoCode owner={owner} repo={repo} />;
      }

      const subAction = segments[2];

      const decodeSegment = (s: string) => {
        try {
          return decodeURIComponent(s);
        } catch {
          return s;
        }
      };
      const decodePath = (segs: string[]) => segs.map(decodeSegment).join('/');

      if (subAction === 'tree') {
        const branch = decodeSegment(segments[3] || '');
        const initialPath = decodePath(segments.slice(4));
        return <RepoCode owner={owner} repo={repo} initialPath={initialPath} initialBranch={branch} />;
      }

      if (subAction === 'blob') {
        const branch = decodeSegment(segments[3] || 'main');
        const filePath = decodePath(segments.slice(4));
        return <FileView owner={owner} repo={repo} branch={branch} filePath={filePath} />;
      }

      if (subAction === 'new') {
        const branch = decodeSegment(segments[3] || 'main');
        const initialDirectory = decodePath(segments.slice(4));
        return <FileEditor owner={owner} repo={repo} branch={branch} initialDirectory={initialDirectory} mode="new" />;
      }

      if (subAction === 'edit') {
        const branch = decodeSegment(segments[3] || 'main');
        const filePath = decodePath(segments.slice(4));
        return <FileEditor owner={owner} repo={repo} branch={branch} filePath={filePath} mode="edit" />;
      }

      if (subAction === 'upload') {
        const branch = decodeSegment(segments[3] || 'main');
        const initialPath = decodePath(segments.slice(4));
        return <UploadFiles owner={owner} repo={repo} branch={branch} initialPath={initialPath} />;
      }

      if (subAction === 'commits') {
        return <Commits owner={owner} repo={repo} />;
      }

      if (subAction === 'commit' && segments.length >= 4) {
        return <CommitDetail owner={owner} repo={repo} sha={segments[3]} />;
      }

      if (subAction === 'branches') {
        return <Branches owner={owner} repo={repo} />;
      }

      if (subAction === 'tags') {
        return <Tags owner={owner} repo={repo} />;
      }

      if (subAction === 'releases') {
        if (segments[3] === 'new') {
          return <Releases owner={owner} repo={repo} initialTab="releases" initialCompose={true} />;
        }
        if (segments[3] === 'tag' && segments[4]) {
          return <Releases owner={owner} repo={repo} initialTab="releases" filterTag={decodeSegment(segments[4])} />;
        }
        return <Releases owner={owner} repo={repo} initialTab="releases" />;
      }

      if (subAction === 'issues') {
        if (segments[3] === 'new') {
          return <NewIssue owner={owner} repo={repo} />;
        }
        if (segments[3]) {
          return <IssueDetail owner={owner} repo={repo} index={parseInt(segments[3], 10)} />;
        }
        return <IssuesList owner={owner} repo={repo} />;
      }

      if (subAction === 'pulls') {
        if (segments[3]) {
          return <PullDetail owner={owner} repo={repo} index={parseInt(segments[3], 10)} />;
        }
        return <PullsList owner={owner} repo={repo} />;
      }

      if (subAction === 'compare') {
        return <CompareBranches key={currentPath + currentSearch} owner={owner} repo={repo} />;
      }

      if (subAction === 'actions') {
        const parsedRunId = segments[3] ? parseInt(segments[3], 10) : undefined;
        return <Actions owner={owner} repo={repo} runId={parsedRunId && !Number.isNaN(parsedRunId) ? parsedRunId : undefined} />;
      }

      if (subAction === 'packages') {
        return <Packages owner={owner} repo={repo} />;
      }

      if (subAction === 'projects') {
        if (segments[3]) {
          return <ProjectBoard owner={owner} repo={repo} projectId={parseInt(segments[3], 10)} />;
        }
        return <ProjectsList owner={owner} repo={repo} />;
      }

      if (subAction === 'sprints') {
        return <SprintsPage owner={owner} repo={repo} />;
      }

      if (subAction === 'wiki') {
        const slug = segments.slice(3).join('/') || 'Home';
        return <Wiki owner={owner} repo={repo} initialSlug={slug} />;
      }

      if (subAction === 'pages') {
        return <PagesSettings owner={owner} repo={repo} />;
      }

      if (subAction === 'settings') {
        return <RepoSettings owner={owner} repo={repo} />;
      }
    }

    // Single segment fallback: /:username (e.g. /sanjeev like GitHub)
    if (segments.length === 1) {
      return <UserProfile username={segments[0]} />;
    }

    // 404 Not Found fallback
    return (
      <div className="py-24 text-center space-y-3">
        <h1 className="text-4xl font-extrabold text-gray-900 dark:text-white">404</h1>
        <p className="text-sm text-gray-500 dark:text-dark-muted">The requested page does not exist.</p>
        <a href="/" className="inline-block text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline">
          Return to Homepage
        </a>
      </div>
    );
  };

  return (
    <GlobalDialogProvider>
      <div className="min-h-screen bg-gray-50 dark:bg-dark-bg text-gray-900 dark:text-dark-text flex flex-col">
        {/* Top Slim Loading Progress Bar */}
        <div
          aria-hidden="true"
          className={`fixed top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-emerald-500 via-teal-400 to-emerald-600 z-[9999] pointer-events-none transition-all duration-300 ease-out ${
            isNavigating ? 'opacity-100 w-full' : 'opacity-0 w-0'
          }`}
        />
        {!currentPath.startsWith('/f/') && <Navbar />}
        <main className="flex-1">{renderRoute()}</main>
      </div>
    </GlobalDialogProvider>
  );
};

