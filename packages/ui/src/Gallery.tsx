// Every shared component on one page (docs/UX-PLAN.md step 15), so a change to one is seen at once. Settings → Advanced shows it.
import { useState } from 'react';
import { askConfirm } from './dialog';
import { Button, EmptyState, Field, Message, Table } from './components';
import { DateText } from './DateText';
import { Menu } from './Menu';
import { Tabs } from './Tabs';
import { Toolbar } from './Toolbar';

export function Gallery() {
  const [tab, setTab] = useState<'one' | 'two'>('one');
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  return (
    <div>
      <h4>Buttons</h4>
      <p>
        <Button kind="primary">Primary</Button> <Button>Plain</Button> <Button kind="quiet">Quiet</Button> <Button kind="danger">Danger</Button> <Button kind="link">A link</Button> <Button disabled>Not now</Button>
      </p>
      <h4>Tabs and toolbar</h4>
      <Tabs className="subtabs" label="Example tabs" items={[{ id: 'one' as const, label: 'One' }, { id: 'two' as const, label: 'Two' }]} value={tab} onChange={setTab} />
      <Toolbar>
        <button type="button">Cut</button>
        <button type="button">Copy</button>
        <button type="button">Paste</button>
      </Toolbar>
      <h4>Menu and dialog</h4>
      <p>
        <Button aria-haspopup="menu" onClick={(e) => setMenu({ x: e.clientX, y: e.clientY })}>Open a menu</Button> <Button onClick={() => void askConfirm({ title: 'An example', body: 'Nothing happens either way.', action: 'All right' })}>Ask something</Button>
      </p>
      {menu && <Menu x={menu.x} y={menu.y} label="Example menu" onClose={() => setMenu(null)} items={[{ label: 'Open', hint: 'Enter' }, { label: 'Delete', danger: true }, { label: 'Not now', disabled: true, why: 'Nothing is selected.' }]} />}
      <h4>Messages</h4>
      <Message tone="error">Something went wrong.</Message>
      <Message tone="warn">Take care.</Message>
      <Message tone="info">It is done.</Message>
      <EmptyState>Nothing here yet.</EmptyState>
      <h4>Fields, tables and dates</h4>
      <Field label="Name" hint="As it appears to others.">
        <input defaultValue="Ana" />
      </Field>
      <Table className="table">
        <thead>
          <tr><th>Book</th><th>Due</th></tr>
        </thead>
        <tbody>
          <tr><td>Book One</td><td><DateText value="2027-03-31" /></td></tr>
        </tbody>
      </Table>
    </div>
  );
}
