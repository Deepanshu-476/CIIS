import React, { useState, useEffect, Suspense } from 'react';
import { styled, useTheme } from '@mui/material/styles';
import {
  CssBaseline,
  useMediaQuery,
  Drawer,
  Box
} from '@mui/material';
import { Outlet, useLocation } from 'react-router-dom';

import Header from './Header';
import Sidebar from './Sidebar';
import SupportChatWidget from './pages/SupportChatWidget';
import MessengerDropdown from './components/MessengerDropdown';
import { CallProvider } from '../context/CallContext';
import { MyAiProvider } from '../context/MyAiContext';
import RouteBoundaryLoader from '../components/RouteBoundaryLoader';
import PageAccessGate, { hasCompanyPlanAccess } from './components/PageAccessGate';
import FeedbackQuestionnairePopup from '../components/FeedbackQuestionnairePopup';
import useTaskRealtime from '../hooks/useTaskRealtime';
import PromoPopup from '../promotions/PromoPopup';
import { useAuth } from '../context/useAuth';
import { trackPageView } from '../utils/activityTracker';

const drawerWidthOpen = 236;
const drawerWidthClosed = 70;
const SIDEBAR_TRANSITION = '0.28s cubic-bezier(0.4, 0, 0.2, 1)';

const LayoutContainer = styled(Box)({
  display: 'flex',
  minHeight: '100vh',
  width: '100%',
  backgroundColor: '#f8faff',
});

const MainContent = styled('main', {
  shouldForwardProp: (prop) => prop !== 'isMobile' && prop !== 'isSidebarHovered',
})(({ isMobile, isSidebarHovered }) => ({
  flexGrow: 1,
  padding: 0,
  minHeight: 'calc(100dvh - 64px)',
  width: '100%',
  overflow: 'auto',
  backgroundColor: '#f8faff',
  transition: `margin ${SIDEBAR_TRANSITION}, width ${SIDEBAR_TRANSITION}`,

  ...(!isMobile && {
    marginLeft: `${drawerWidthClosed}px`,
    width: `calc(100% - ${drawerWidthClosed}px)`,

    // QA B08: the hover-expanded sidebar overlays the page (it is position: fixed with a shadow);
    // the content keeps its width so cards no longer squeeze, wrap or jump.
  }),

  ...(isMobile && {
    marginLeft: 0,
    width: '100%',
  }),
}));

const UserLayout = () => {
  useTaskRealtime();
  const { user } = useAuth();
  const location = useLocation();
  const normalizedPath = location.pathname.replace(/\/+$/, '');
  const isDashboard = [
    '/ciisUser/user-dashboard',
    '/ciisUser/dashboard-1',
    '/ciisUser/dashboard-overview',
    '/ciisUser/dashboard-overview-preview',
  ].includes(normalizedPath);
  const [isSidebarHovered, setIsSidebarHovered] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const theme = useTheme();

  // User Activity: count which company pages this user opens and for how long.
  useEffect(() => {
    trackPageView(location.pathname);
  }, [location.pathname]);

  // QA B11: the page scrolls inside MainContent, so a new route kept the previous page's scroll
  // position. Reset it (and the window, for layouts that scroll the body) on every route change.
  const mainContentRef = React.useRef(null);
  useEffect(() => {
    mainContentRef.current?.scrollTo?.({ top: 0, left: 0 });
    window.scrollTo(0, 0);
  }, [location.pathname]);
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));

  const isClientUser = React.useMemo(() => {
    const rawRole = user?.companyRole || user?.role || user?.jobRoleName || user?.jobRole || user?.designation || '';
    const roleName = typeof rawRole === 'object' ? (rawRole.roleName || rawRole.name || rawRole.title || '') : String(rawRole);
    return (
      roleName.trim().toLowerCase() === 'client' ||
      String(user?.companyRole || '').trim().toLowerCase() === 'client' ||
      location.pathname.startsWith('/client')
    );
  }, [user, location.pathname]);

  const leaveTimerRef = React.useRef(null);

  const handleSidebarMouseEnter = () => {
    if (!isMobile) {
      if (leaveTimerRef.current) {
        clearTimeout(leaveTimerRef.current);
        leaveTimerRef.current = null;
      }
      setIsSidebarHovered(true);
    }
  };

  const handleSidebarMouseLeave = () => {
    if (!isMobile) {
      if (leaveTimerRef.current) {
        clearTimeout(leaveTimerRef.current);
      }
      leaveTimerRef.current = setTimeout(() => {
        setIsSidebarHovered(false);
      }, 120);
    }
  };

  useEffect(() => {
    return () => {
      if (leaveTimerRef.current) {
        clearTimeout(leaveTimerRef.current);
      }
    };
  }, []);

  const toggleMobileSidebar = () => {
    setMobileSidebarOpen(!mobileSidebarOpen);
  };

  const handleCloseMobileSidebar = () => {
    if (isMobile) {
      setMobileSidebarOpen(false);
    }
  };

  useEffect(() => {
    if (!isMobile) {
      setMobileSidebarOpen(false);
    }
  }, [isMobile]);

  useEffect(() => {
    setIsSidebarHovered(false);
    if (isMobile) {
      setMobileSidebarOpen(false);
    }
  }, [location.pathname, isMobile]);

  return (
    // CallProvider wraps the chat popup as well as the pages: outside it, useCall() is a no-op.
    <CallProvider>
      <MyAiProvider>
        <LayoutContainer>
      <CssBaseline />

      <Header
        toggleSidebar={toggleMobileSidebar}
        isMobile={isMobile}
        isDashboard={isDashboard}
      />

      {!isMobile && (
        <Box
          onMouseEnter={handleSidebarMouseEnter}
          onMouseLeave={handleSidebarMouseLeave}
          sx={{
            position: 'fixed',
            left: 0,
            top: 64,
            height: 'calc(100vh - 64px)',
            width: isSidebarHovered ? drawerWidthOpen : drawerWidthClosed,
            transition: `width ${SIDEBAR_TRANSITION}, box-shadow ${SIDEBAR_TRANSITION}`,
            boxShadow: isSidebarHovered ? '8px 0 24px rgba(15, 23, 42, 0.14)' : 'none',
            zIndex: theme.zIndex.drawer,
          }}
        >
          <Sidebar
            isOpen={isSidebarHovered}
            drawerWidthOpen={drawerWidthOpen}
            drawerWidthClosed={drawerWidthClosed}
          />
        </Box>
      )}

      {isMobile && (
        <Drawer
          variant="temporary"
          anchor="left"
          open={mobileSidebarOpen}
          onClose={handleCloseMobileSidebar}
          ModalProps={{
            keepMounted: true,
            BackdropProps: { invisible: false }
          }}
          sx={{
            '& .MuiDrawer-paper': {
              boxSizing: 'border-box',
              width: drawerWidthOpen,
              top: 56,
              height: 'calc(100% - 56px)',
            },
          }}
        >
          <Sidebar
            isOpen={true}
            closeSidebar={handleCloseMobileSidebar}
            isMobile={isMobile}
          />
        </Drawer>
      )}

      <MainContent
        ref={mainContentRef}
        className={isSidebarHovered ? 'ClientDashboard-sidebar-open' : ''}
        isMobile={isMobile}
        isSidebarHovered={isSidebarHovered}
        sx={{
          maxWidth: '100%',
          overflow: 'auto',
          padding: 0,
          mt: isMobile ? 7 : 8,
        }}
      >
          <Box
            className="UserLayout-page-shell"
            sx={{
              width: '100%',
              maxWidth: '100%',
              minHeight: { xs: 'calc(100dvh - 56px)', md: 'calc(100dvh - 64px)' },
              overflow: 'visible',
              boxSizing: 'border-box',
              backgroundColor: '#f8faff',
              // Bottom space clears the stacked Chats and Support buttons (bottom right) so pagers and
              // last-row actions stay clickable when scrolled to the end.
              padding: { xs: '10px 12px 160px', sm: '14px 18px 160px' },
              '& > *': {
                minHeight: '100%',
                padding: '0 !important',
                background: 'transparent !important',
                boxSizing: 'border-box',
              },
            }}
          >
            <Suspense fallback={<RouteBoundaryLoader label="Loading page..." />}>
              <PageAccessGate>
                <Outlet />
              </PageAccessGate>
            </Suspense>
          </Box>
        </MainContent>
        <FeedbackQuestionnairePopup />
        <PromoPopup userId={user?._id || user?.id} enabled={!isClientUser} />
        {!isClientUser && <SupportChatWidget />}
        {!isClientUser && hasCompanyPlanAccess('chat') && <MessengerDropdown />}
        </LayoutContainer>
      </MyAiProvider>
    </CallProvider>
  );
};

export default UserLayout;
