import { app, Menu, type MenuItemConstructorOptions } from 'electron';

export interface MenuActions {
  openAdd(): void;
  reopen(): void;
  promoteAt(index: number): void;
  reloadMain(): void;
  reloadAll(): void;
  toggleFillMain(): void;
  toggleMuteMain(): void;
  toggleAdsMain(): void;
  toggleLayout(): void;
  toggleArranging(): void;
  togglePanel(): void;
  togglePanelPin(): void;
  chooseScreens(): void;
  moveMainToNextScreen(): void;
  cycleSound(): void;
  toggleToolbar(): void;
  distrustAll(): void;
  /** Left out when this copy cannot update itself. */
  updates?: { check(): void; previews: boolean; setPreviews(on: boolean): void };
}

/** The usual one of macOS, with updates in the usual place. */
function appMenu(updates: MenuActions['updates']): MenuItemConstructorOptions {
  if (!updates) return { role: 'appMenu' };
  return {
    label: app.name,
    submenu: [
      { role: 'about' },
      { label: 'Check for Updates…', click: updates.check },
      {
        label: 'Include Alpha and Beta Versions',
        type: 'checkbox',
        checked: updates.previews,
        click: (item) => updates.setPreviews(item.checked),
      },
      { type: 'separator' },
      { role: 'services' },
      { type: 'separator' },
      { role: 'hide' },
      { role: 'hideOthers' },
      { role: 'unhide' },
      { type: 'separator' },
      { role: 'quit' },
    ],
  };
}

export function buildMenu(actions: MenuActions): Menu {
  const mac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [
    ...(mac ? [appMenu(actions.updates)] : []),
    {
      label: 'Streams',
      submenu: [
        { label: 'Add Stream…', accelerator: 'CmdOrCtrl+N', click: actions.openAdd },
        {
          label: 'Reopen Closed Stream',
          accelerator: 'CmdOrCtrl+Shift+T',
          click: actions.reopen,
        },
        { type: 'separator' },
        { label: 'Reload Main', accelerator: 'CmdOrCtrl+R', click: actions.reloadMain },
        { label: 'Reload All', accelerator: 'CmdOrCtrl+Shift+R', click: actions.reloadAll },
        {
          label: 'Video Only / Whole Page',
          accelerator: 'CmdOrCtrl+E',
          click: actions.toggleFillMain,
        },
        {
          label: 'Block or Allow Adverts in Main',
          accelerator: 'CmdOrCtrl+Shift+A',
          click: actions.toggleAdsMain,
        },
        { label: 'Ask About Passwords Again', click: actions.distrustAll },
        { type: 'separator' },
        ...Array.from({ length: 9 }, (_, i) => ({
          label: `Watch Stream ${i + 1}`,
          accelerator: `CmdOrCtrl+${i + 1}`,
          click: () => actions.promoteAt(i),
        })),
        ...(mac ? [] : [{ type: 'separator' } as const, { role: 'quit' } as const]),
      ],
    },
    { role: 'editMenu' },
    {
      label: 'Sound',
      submenu: [
        { label: 'Mute Main', accelerator: 'CmdOrCtrl+Shift+M', click: actions.toggleMuteMain },
        { label: 'Next Sound Mode', accelerator: 'CmdOrCtrl+Shift+S', click: actions.cycleSound },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'One Large / Equal', accelerator: 'CmdOrCtrl+L', click: actions.toggleLayout },
        { label: 'Arrange Streams', accelerator: 'CmdOrCtrl+D', click: actions.toggleArranging },
        { label: 'Show or Hide Stats', accelerator: 'CmdOrCtrl+I', click: actions.togglePanel },
        {
          label: 'Keep Stats Open or Hide Them',
          accelerator: 'CmdOrCtrl+Shift+I',
          click: actions.togglePanelPin,
        },
        {
          label: 'Choose Screens…',
          accelerator: 'CmdOrCtrl+Shift+F',
          click: actions.chooseScreens,
        },
        {
          label: 'Move Main to Next Screen',
          accelerator: 'CmdOrCtrl+Shift+D',
          click: actions.moveMainToNextScreen,
        },
        {
          label: 'Show or Hide Toolbar',
          accelerator: 'CmdOrCtrl+B',
          click: actions.toggleToolbar,
        },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ];
  return Menu.buildFromTemplate(template);
}
