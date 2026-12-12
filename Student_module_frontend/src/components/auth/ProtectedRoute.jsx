import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useStudentAuth } from '../../context/StudentAuthContext';

/** Guards every student portal route — a missing/invalid token redirects to login instead of
 * rendering a dashboard shell that then floods every widget with auth-failure errors.
 *
 * The page is shown only once its profile is in: right after login the profile is fetched
 * first, behind the spinner, and THEN the page mounts. It used to mount the page, notice the
 * profile was missing, hide it behind the spinner and mount it again — so everything on it
 * (notification count, sidebar badges…) was fetched twice. A later background refresh of the
 * profile never hides the page again. */
export const ProtectedRoute = ({ children }) => {
  const { loading, isAuthenticated, student, refetchProfile } = useStudentAuth();
  // true once this guard has asked for the profile (or found it already loaded)
  const [asked, setAsked] = useState(Boolean(student));

  // This component mounts fresh the moment the user lands here right after login (the
  // unauthenticated login route is a separate <Route>, so the context's one-time mount-time
  // profile fetch never re-ran) — pick up the now-valid token immediately.
  useEffect(() => {
    if (isAuthenticated && !student) refetchProfile();
    setAsked(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!isAuthenticated) {
    return <Navigate to="/student/login" replace />;
  }

  // first load only: wait for the profile (if it cannot be loaded, show the page anyway, as before)
  if (!student && (!asked || loading)) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="w-8 h-8 animate-spin text-brand-600" />
      </div>
    );
  }

  return children;
};

export default ProtectedRoute;
