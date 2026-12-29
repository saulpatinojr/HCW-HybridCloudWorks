/** In an opened item: what it looks like on the owner's other calendars. Nothing until Outlook is connected. */
import React, { useContext } from 'react';
import { OutsideContext } from './useOutlook';
import { outsideWords } from './outsideWords';

export default function OutsideLine({ item }) {
  const connection = useContext(OutsideContext);
  if (connection?.status !== 'connected') return null;
  const words = outsideWords(item, connection.send);
  return (
    <dl className="m-0">
      <dt className="text-sm text-muted-foreground">On your other calendars</dt>
      <dd className="m-0 break-words font-medium">{words || 'Not sent'}</dd>
    </dl>
  );
}
