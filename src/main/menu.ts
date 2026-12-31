import { app, Menu, type MenuItemConstructorOptions } from 'electron';
import type { Channel } from '../shared/channel';
import { type AppState, isCustom, SOUND_MODES, SOUND_NAMES, type SoundMode } from '../shared/state';
import { percent, QUIET_VOLUMES } from '../shared/volume';

export interface MenuActions {
  openAdd(): void;
  reopen(): void;
  promoteAt(index: number): void;
  backMain(): void;
  forwardMain(): void;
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
  toggleBarHiding(): void;
  toggleBarSide(): void;
  distrustAll(): void;
  tour(): void;
  /** Left out when this copy cannot update itself. */
  updates?: {
    check(): void;
    channel: Channel;
    channels: Channel[];
    choose(channel: Channel): void;
  };
}

const CHANNEL_NAMES: Record<Channel, string> = {
  stable: 'Stable',
  beta: 'Beta (Less Tested)',
  alpha: 'Alpha (Unfinished)',
};

function updateItems(updates: MenuActions['updates']): MenuItemConstructorOptions[] {
  if (!updates) return [];
  return [
    { label: 'Check for Updates…', click: updates.check },
    {
      label: 'Versions to Get',
      submenu: updates.channels.map((channel) => ({
        label: CHANNEL_NAMES[channel],
        type: 'radio',
        checked: channel === updates.channel,
        click: () => updates.choose(channel),
      })),
    },
  ];
}

/** The usual one of macOS, with updates in the usual place. */
function appMenu(updates: MenuActions['updates']): MenuItemConstructorOptions {
  if (!updates) return { role: 'appMenu' };
  return {
    label: app.name,
    submenu: [
      { role: 'about' },
      ...updateItems(updates),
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
        { label: 'Back in Main', accelerator: 'CmdOrCtrl+[', click: actions.backMain },
        { label: 'Forward in Main', accelerator: 'CmdOrCtrl+]', click: actions.forwardMain },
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
          label: 'Keep Toolbar in View or Hide It',
          accelerator: 'CmdOrCtrl+B',
          click: actions.toggleBarHiding,
        },
        {
          label: 'Tabs at the Top / at the Side',
          accelerator: 'CmdOrCtrl+Shift+B',
          click: actions.toggleBarSide,
        },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      label: 'Help',
      submenu: [
        { label: 'Take the Tour', click: actions.tour },
        // Where Windows and Linux have what the app's own menu has on macOS.
        ...(mac
          ? []
          : [
              { type: 'separator' } as const,
              ...updateItems(actions.updates),
              { role: 'about' } as const,
            ]),
      ],
    },
  ];
  return Menu.buildFromTemplate(template);
}

const volumes = (options: number[], current: number, choose: (volume: number) => void) =>
  options.map((volume) => ({
    label: percent(volume),
    type: 'checkbox' as const,
    checked: volume === current,
    click: () => choose(volume),
  }));

export function soundMenu(
  state: AppState,
  choose: (sound: SoundMode) => void,
  setQuiet: (volume: number) => void,
): MenuItemConstructorOptions[] {
  const { sound, quiet } = state;
  const custom = isCustom(state);
  return [
    ...SOUND_MODES.map((mode) => ({
      label: SOUND_NAMES[mode],
      type: 'checkbox' as const,
      checked: mode === sound && !custom,
      click: () => choose(mode),
    })),
    // Only a sign. Volumes set by hand are what makes it so.
    { label: 'Custom, Set by Hand', type: 'checkbox', checked: custom, enabled: false },
    { type: 'separator' },
    {
      label: `Quiet Others Play at ${percent(quiet)}`,
      enabled: sound === 'quiet',
      submenu: volumes(QUIET_VOLUMES, quiet, setQuiet),
    },
  ];
}
