import { Fragment } from 'react';
import { isSeriesPage, type Page } from '../shared/api';
import { Avatar } from './Avatar';
import { Emblem } from './brand/Emblem';

interface Item {
  page: Page;
  label: string;
  icon: JSX.Element;
}

const svg = (d: string) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);

const ICON = {
  home: svg('M3 11.5 12 4l9 7.5M5.5 10v9.5h5v-5.5h3v5.5h5V10'),
  series: svg('M4 5.5h5v14H4zM10.5 5.5h5v14h-5zM17 6.2l3.6-.9 3 13.6-3.6.9z'),
  mybooks: svg('M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15.5H6.5A1.5 1.5 0 0 0 5 20V4.5ZM5 20a1.5 1.5 0 0 0 1.5 1.5H19M9 7h6M9 10.5h6'),
  overview: svg('M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z'),
  planner: svg('M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-12ZM4 10h16M8 3.5V7m8-3.5V7'),
  develop: svg('M4 5.5A1.5 1.5 0 0 1 5.5 4H20v14H5.5A1.5 1.5 0 0 0 4 19.5v-14ZM4 19.5A1.5 1.5 0 0 0 5.5 21H20M12 8v5m0 2.5v.5'),
  outline: svg('M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01'),
  beta: svg('M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Zm9.5 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z'),
  write: svg('M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17v3Zm9-13 4 4'),
  edit: svg('M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17v3Zm0 0h16'),
  art: svg('M4 5h16v14H4zM4 15l4.5-4.5 4 4 3-3L20 16M15.5 8.5h.01'),
  publish: svg('M5 12.5l4.5 4.5L19 7.5M4 4h16v16H4z'),
  matter: svg('M5 4.5h6v15H5v-15ZM13 4.5h6v15h-6v-15ZM7 8h2M7 11h2M15 8h2M15 11h2M15 14h2'),
  format: svg('M6 3.5h9l3 3V20.5H6V3.5ZM9 8h6M9 11.5h6M9 15h3.5'),
  launch: svg('M5 19c1-5 4-9 9-12l5-2-2 5c-3 5-7 8-12 9ZM9 15l-3 3M15 9h.01'),
  files: svg('M6 3.5h8l4 4V20.5H6V3.5ZM14 3.5V8h4M9 13h6M9 16.5h6'),
  notes: svg('M5 4.5h14v11.5l-4 4H5v-15.5ZM15 20v-4h4M8 9h8M8 12.5h5'),
  market: svg('M3 3v18h18M7 15l4-5 3 3 5-7'),
  finance: svg('M12 3v18M16.5 7.5c-.8-1-2.3-1.5-4.5-1.5-2.5 0-4 1.1-4 2.8 0 4.4 8.5 1.8 8.5 6.2 0 1.8-1.7 3-4.5 3-2.2 0-3.8-.6-4.8-1.8')
};

/**
 * Inside a Series: its tools, in the order a book is made (docs/OVERHAUL-PLAN.md section 4.3). The page ids are the ones each tool had before the
 * overhaul; only the names changed (Canon is Develop, Editing is Edit, Art is Cover & Art, Preflight is Publish).
 */
const SERIES: Item[] = [
  { page: 'overview', label: 'Overview', icon: ICON.overview },
  { page: 'planner', label: 'Planner', icon: ICON.planner },
  { page: 'canon', label: 'Develop', icon: ICON.develop },
  { page: 'outline', label: 'Outline', icon: ICON.outline },
  { page: 'write', label: 'Write', icon: ICON.write },
  { page: 'editing', label: 'Edit', icon: ICON.edit },
  { page: 'beta', label: 'Beta', icon: ICON.beta },
  { page: 'art', label: 'Cover & Art', icon: ICON.art },
  { page: 'matter', label: 'Matter', icon: ICON.matter },
  { page: 'format', label: 'Format', icon: ICON.format },
  { page: 'preflight', label: 'Publish', icon: ICON.publish },
  { page: 'launch', label: 'Launch', icon: ICON.launch }
];
const SERIES_AFTER: Item[] = [
  { page: 'files', label: 'Files', icon: ICON.files },
  { page: 'notes', label: 'Notes', icon: ICON.notes }
];
/** The Series' tools by what they are for. */
const SERIES_GROUPS: [string, Page[]][] = [['Plan', ['overview', 'planner', 'canon', 'outline']], ['Write', ['write', 'editing', 'beta']], ['Produce', ['art', 'matter', 'format']], ['Publish', ['preflight', 'launch']]];
/** Outside a Series: the Studio's pages, and Market, which belongs to no Studio's project. */
const STUDIO: Item[] = [
  { page: 'home', label: 'Series', icon: ICON.series },
  { page: 'mybooks', label: 'My Books', icon: ICON.mybooks }
];
const MARKET: Item = { page: 'market', label: 'Market', icon: ICON.market };
const FINANCE: Item = { page: 'finance', label: 'Finance', icon: ICON.finance };
const ASSISTANTS: Item = { page: 'assistants', label: 'Extensions', icon: svg('M12 3l1.8 4.7L18.5 9.5 13.8 11.3 12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3Zm6.5 11 .9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9.9-2.1Z') };
const ADMIN: Item = { page: 'admin', label: 'Templates', icon: svg('M12 3 4.5 6v5.5c0 4.4 3.1 8.1 7.5 9.5 4.4-1.4 7.5-5.1 7.5-9.5V6L12 3Zm-3 9 2.2 2.2L15.5 9.8') };
const PEOPLE: Item = { page: 'people', label: 'People & access', icon: svg('M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-5.5 8c0-3 2.4-5 5.5-5s5.5 2 5.5 5M16.5 11a2.5 2.5 0 1 0 0-5M17 14.2c2 .4 3.5 2 3.5 4.8') };
const READ: Item = { page: 'read', label: 'Read', icon: svg('M4 5.5C6.5 4.5 9.5 4.5 12 6c2.5-1.5 5.5-1.5 8-.5V19c-2.5-1-5.5-1-8 .5-2.5-1.5-5.5-1.5-8-.5V5.5ZM12 6v13.5') };
const INBOX: Item = { page: 'inbox', label: 'Inbox', icon: svg('M4 13h4l1.5 3h5L16 13h4M5.5 5h13L21 13v5.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V13Z') };
const SETTINGS: Item = { page: 'settings', label: 'Settings', icon: svg('M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM19.4 13.5a7.7 7.7 0 0 0 0-3l1.9-1.5-2-3.4-2.3.9a7.6 7.6 0 0 0-2.6-1.5L14 2.5h-4l-.4 2.5a7.6 7.6 0 0 0-2.6 1.5l-2.3-.9-2 3.4L4.6 10.5a7.7 7.7 0 0 0 0 3l-1.9 1.5 2 3.4 2.3-.9a7.6 7.6 0 0 0 2.6 1.5l.4 2.5h4l.4-2.5a7.6 7.6 0 0 0 2.6-1.5l2.3.9 2-3.4-1.9-1.5Z') };

/**
 * The left rail. Inside a Series it lists that Series' tools and nothing that leads to another Series (the way out is the header's *Studio*
 * button). Outside one it lists the Studio's pages. Market is global, so it is in both; settings and the profile are at the foot of both.
 */
export function Rail({ page, inSeries = isSeriesPage(page), onGo, isAdmin, canRead, updateAvailable, unread = 0 }: { page: Page; inSeries?: boolean; onGo: (p: Page) => void; isAdmin: boolean; canRead: boolean; updateAvailable: boolean; /** Unread notifications, for the Inbox's badge. */ unread?: number }) {
  const item = (it: Item) => (
    <li key={it.page}>
      <button type="button" className="rail-btn" aria-label={it.label} aria-current={page === it.page ? 'page' : undefined} title={it.label} onClick={() => onGo(it.page)}>
        {it.icon}
        <span className="rail-label">{it.label}</span>
        {it.page === 'settings' && updateAvailable && <span className="rail-dot" role="img" aria-label="An update is available" />}
        {it.page === 'inbox' && unread > 0 && <span className="rail-badge" role="img" aria-label={`${unread} unread`}>{unread > 99 ? '99+' : unread}</span>}
      </button>
    </li>
  );
  return (
    <nav className="rail" aria-label="Cadrel">
      <div className="rail-mark" role="img" aria-label="Cadrel">
        <span className="mark-tile"><Emblem size={30} /></span>
      </div>
      {/* the tools scroll when the window is short; Inbox, Profile and Settings below never do */}
      <div className="rail-scroll">
      {inSeries ? (
        <>
          {SERIES_GROUPS.map(([name, pages], i) => (
            <Fragment key={name}>
              {i > 0 && <hr className="rail-sep" />}
              <ul aria-label={name}>{SERIES.filter((x) => pages.includes(x.page)).map(item)}</ul>
            </Fragment>
          ))}
          <hr className="rail-sep" />
          <ul>{SERIES_AFTER.map(item)}</ul>
          <hr className="rail-sep" />
          <ul>{item(MARKET)}</ul>
        </>
      ) : (
        <>
          <ul aria-label="Studio pages">{STUDIO.map(item)}</ul>
          <hr className="rail-sep" />
          <ul>{[MARKET, FINANCE, ...(canRead ? [READ] : [])].map(item)}</ul>
          <hr className="rail-sep" />
          <ul>{item(ASSISTANTS)}</ul>
        </>
      )}
      </div>
      <ul className="rail-foot">
        {!inSeries && isAdmin && item(PEOPLE)}
        {!inSeries && isAdmin && item(ADMIN)}
        {item(INBOX)}
        <li>
          <button type="button" className="rail-btn" aria-label="Profile" aria-current={page === 'profile' ? 'page' : undefined} title="Your profile" onClick={() => onGo('profile')}>
            <span aria-hidden="true"><Avatar size={26} /></span>
            <span className="rail-label">Profile</span>
          </button>
        </li>
        {item(SETTINGS)}
      </ul>
    </nav>
  );
}
