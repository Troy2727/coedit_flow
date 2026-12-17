'use client';

import { useState } from 'react';
import {
  ClientSideSuspense,
  useInboxNotifications,
  useMarkAllInboxNotificationsAsRead,
  useUnreadInboxNotificationsCount,
} from '@liveblocks/react/suspense';
import { InboxNotification, InboxNotificationList, LiveblocksUiConfig } from '@liveblocks/react-ui';
import { Bell, BellOff } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Segmented } from '@/components/ui/segmented';

/** Bell icon with a dot for unread notifications; opens the Unread / All list. */
export default function Notifications() {
  // Liveblocks loads notifications in the browser only; keep the bell's space until then.
  return (
    <ClientSideSuspense fallback={<div className="size-10" />}>
      <NotificationsBell />
    </ClientSideSuspense>
  );
}

function NotificationsBell() {
  const { inboxNotifications } = useInboxNotifications();
  const { count } = useUnreadInboxNotificationsCount();
  const markAllAsRead = useMarkAllInboxNotificationsAsRead();
  const [tab, setTab] = useState<'unread' | 'all'>('unread');
  const shown = tab === 'unread' ? inboxNotifications.filter((n) => !n.readAt) : inboxNotifications;

  return (
    <Popover>
      <PopoverTrigger
        className="relative flex size-10 items-center justify-center rounded-lg"
        aria-label={count ? `Notifications (${count} unread)` : 'Notifications'}
      >
        <Bell className="size-6 text-white" />
        {count > 0 && <span className="absolute right-2 top-2 z-20 size-2 rounded-full bg-blue-500" />}
      </PopoverTrigger>
      <PopoverContent align="end" className="shad-popover">
        <div className="mb-3 flex items-center justify-between gap-3 px-1">
          <h2 className="text-base font-semibold text-white">Notifications</h2>
          <button
            type="button"
            onClick={markAllAsRead}
            disabled={count === 0}
            className="text-sm font-medium text-blue-100 transition-colors hover:text-white disabled:pointer-events-none disabled:opacity-40"
          >
            Mark all as read
          </button>
        </div>
        <Segmented
          label="Filter notifications"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'unread', label: `Unread (${count})` },
            { value: 'all', label: 'All' },
          ]}
          className="flex-1"
        />
        <LiveblocksUiConfig overrides={{ INBOX_NOTIFICATION_TEXT_MENTION: (user) => <>{user} mentioned you.</> }}>
          <InboxNotificationList>
            {shown.map((notification) => (
              <InboxNotification
                key={notification.id}
                inboxNotification={notification}
                href={`/documents/${notification.roomId}`}
                className="bg-dark-200 text-white"
                showActions={false}
                kinds={{
                  thread: (props) => <InboxNotification.Thread {...props} showActions={false} showRoomName={false} />,
                  textMention: (props) => <InboxNotification.TextMention {...props} showRoomName={false} />,
                  // Sent by updateDocumentAccess when someone shares a document with you.
                  $documentAccess: (props) => {
                    const { title, email } = props.inboxNotification.activities[0].data;
                    return (
                      <InboxNotification.Custom
                        {...props}
                        title={title as string}
                        aside={<InboxNotification.Avatar userId={email as string} />}
                      >
                        {props.children}
                      </InboxNotification.Custom>
                    );
                  },
                }}
              />
            ))}
          </InboxNotificationList>
          {shown.length === 0 && (
            <div className="flex flex-col items-center gap-2 py-8 text-dark-500">
              <BellOff className="size-8" />
              <p className="text-sm">{tab === 'unread' ? "You're all caught up" : 'No notifications yet'}</p>
            </div>
          )}
        </LiveblocksUiConfig>
      </PopoverContent>
    </Popover>
  );
}
