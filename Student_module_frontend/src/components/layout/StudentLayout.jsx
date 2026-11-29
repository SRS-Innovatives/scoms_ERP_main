import React, { useState } from 'react';
import Topbar from './Topbar';
import StudentSidebar from './StudentSidebar';
import MobileBottomNav from './MobileBottomNav';
import Breadcrumb from './Breadcrumb';
import Footer from './Footer';
import FeatureGate from '../common/FeatureGate';
import PrivacyGate from '../privacy/PrivacyGate';

export const StudentLayout = ({ children }) => {
  // open on desktop, closed on a phone (there it is an overlay that would cover the page on load)
  const [sidebarOpen, setSidebarOpen] = useState(() => (typeof window === 'undefined' ? true : window.innerWidth >= 1024));

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col transition-colors">
      <StudentSidebar isOpen={sidebarOpen} setIsOpen={setSidebarOpen} />

      <div className={`flex-1 flex flex-col transition-all duration-300 ${sidebarOpen ? 'lg:ml-72' : 'lg:ml-20'}`}>
        <Topbar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

        <main className="flex-1 p-4 lg:p-6 max-w-7xl w-full mx-auto">
          <Breadcrumb />
          {/* a page of a module / sub-module Super Admin switched off shows a notice instead */}
          {/* the privacy notice must be accepted first (DPDP Act) — once per notice version */}
          <PrivacyGate><FeatureGate>{children}</FeatureGate></PrivacyGate>
        </main>

        <Footer />
      </div>

      <MobileBottomNav onOpenDrawer={() => setSidebarOpen(true)} />
    </div>
  );
};

export default StudentLayout;
