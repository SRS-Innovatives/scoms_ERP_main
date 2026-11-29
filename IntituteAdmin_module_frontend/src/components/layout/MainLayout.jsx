import React, { useState, Suspense } from 'react';
import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar';
import Navbar from './Navbar';
import Breadcrumbs from './Breadcrumbs';
import Footer from './Footer';
import FeatureGate from '../common/FeatureGate';
import IdleSignOut from '../../../../shared/components/IdleSignOut';

export const MainLayout = () => {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isMobileOpen, setIsMobileOpen] = useState(false);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white flex flex-col font-sans transition-colors duration-300">
      {/* signed out after 30 minutes without activity (also ended on the server) */}
      <IdleSignOut minutes={30} baseUrl={import.meta.env.VITE_API_URL || 'http://localhost:5002'} prefix="/api/v1/admin" tokenKeys={['scoms_admin_token', 'scoms_admin_user']} onSignedOut={() => { window.location.href = '/admin/login'; }} />
      {/* Sidebar Navigation */}
      <Sidebar
        isCollapsed={isCollapsed}
        isMobileOpen={isMobileOpen}
        onCloseMobile={() => setIsMobileOpen(false)}
      />

      {/* Main Body Area */}
      <div
        className={`flex-1 flex flex-col transition-all duration-300 ${
          isCollapsed ? 'lg:ml-20' : 'lg:ml-64'
        }`}
      >
        {/* Sticky Header Navbar */}
        <Navbar
          onToggleSidebar={() => setIsCollapsed(!isCollapsed)}
          onToggleMobile={() => setIsMobileOpen(true)}
        />

        {/* Dynamic Breadcrumbs */}
        <Breadcrumbs />

        {/* Page Content Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {/* Pages are lazy-loaded (routes/AppRoutes.jsx): keep the sidebar/navbar on
              screen and show a spinner only in the content area while a page downloads */}
          <Suspense
            fallback={(
              <div className="flex justify-center py-20">
                <div className="w-8 h-8 border-4 border-indigo-200 border-t-indigo-600 rounded-full animate-spin" />
              </div>
            )}
          >
            {/* a page of a module / sub-module Super Admin switched off shows a notice instead */}
            <FeatureGate><Outlet /></FeatureGate>
          </Suspense>
        </main>

        {/* Global Footer */}
        <Footer />
      </div>
    </div>
  );
};

export default MainLayout;
