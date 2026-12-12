import React, { useMemo } from 'react';
import { useNotification } from '../../context/NotificationContext';
import meetingService from '../../services/meetingService';
import { MeetingsBoard } from '../../../../shared/components/meetings/MeetingsBoard';

/** Online Meetings — the meetings this teacher holds (a whole class or one parent). */
export const StaffMeetingsPage = () => {
  const { success, error } = useNotification();
  const notify = useMemo(() => ({ success, error }), [success, error]);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Online Meetings</h1>
        <p className="text-xs text-slate-500 mt-1">Video parent-teacher meetings for your classes.</p>
      </div>
      <MeetingsBoard api={meetingService} notify={notify} ptmNotesPath="/staff/performance/parent-notes" />
    </div>
  );
};

export default StaffMeetingsPage;
