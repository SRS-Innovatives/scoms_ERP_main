import React, { useState } from 'react';
import MessageLogList from '../../components/communication/MessageLogList';
import WhatsAppComposeModal from '../../components/modals/WhatsAppComposeModal';
import { MessageCircle, Send, CheckCircle2, XCircle } from 'lucide-react';
import broadcastService from '../../services/broadcastService';

export const WhatsAppNoticePage = () => {
  const [showModal, setShowModal] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const columns = [
    { header: 'Recipient', key: 'recipientPhone', render: (val) => <span className="font-mono font-bold text-success-600">{val}</span> },
    { header: 'Message', key: 'message', render: (val) => <span className="text-slate-700 dark:text-slate-300 truncate max-w-xs block">{val}</span> },
    { header: 'Purpose', key: 'purpose', render: (val) => val || '—' },
    { header: 'Provider', key: 'provider' },
    {
      header: 'Status', key: 'status', sortable: false,
      render: (val) => (
        <span className={`flex items-center gap-1 font-semibold text-xs ${val === 'SENT' ? 'text-success-600' : val === 'FAILED' ? 'text-danger-600' : 'text-warning-600'}`}>
          {val === 'SENT' ? <CheckCircle2 className="w-3.5 h-3.5" /> : val === 'FAILED' ? <XCircle className="w-3.5 h-3.5" /> : null}
          {val}
        </span>
      ),
    },
    { header: 'Dispatch Time', key: 'createdAt', render: (val) => <span className="font-mono">{new Date(val).toLocaleString()}</span> },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">WhatsApp Broadcast Center</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Broadcast WhatsApp messages to absentees, fee defaulters, a course, all students, or staff</p>
        </div>
        <button
          onClick={() => setShowModal(true)}
          className="flex items-center gap-2 px-5 py-2.5 bg-success-600 hover:bg-success-700 text-white font-bold text-xs rounded-xl shadow-md"
        >
          <Send className="w-4 h-4" />
          <span>Compose WhatsApp Broadcast</span>
        </button>
      </div>

      <MessageLogList fetchLogs={broadcastService.getWhatsappLogs} columns={columns} label="WhatsApp" searchPlaceholder="Search phone number or message…" emptyTitle="No WhatsApp Messages Sent Yet" emptyDescription="Compose a WhatsApp broadcast to get started." emptyIcon={MessageCircle} reloadKey={reloadKey} />

      <WhatsAppComposeModal isOpen={showModal} onClose={() => { setShowModal(false); setReloadKey((k) => k + 1); }} />
    </div>
  );
};

export default WhatsAppNoticePage;
