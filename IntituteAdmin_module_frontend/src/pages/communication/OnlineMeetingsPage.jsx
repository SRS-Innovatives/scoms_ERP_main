import React, { useMemo } from 'react';
import { useNotification } from '../../context/NotificationContext';
import meetingService from '../../services/meetingService';
import { MeetingsBoard } from '../../../../shared/components/meetings/MeetingsBoard';

/** Online Meetings — every video parent-teacher meeting of the school (schedule, change, cancel, who joined). */
export const OnlineMeetingsPage = () => {
  const { notifySuccess, notifyError } = useNotification();
  const notify = useMemo(() => ({ success: notifySuccess, error: notifyError }), [notifySuccess, notifyError]);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Online Meetings</h1>
        <p className="text-xs text-slate-500 mt-1">Every video parent-teacher meeting in the school — by any teacher or the office.</p>
      </div>
      <MeetingsBoard api={meetingService} notify={notify} showHost />
    </div>
  );
};

export default OnlineMeetingsPage;
