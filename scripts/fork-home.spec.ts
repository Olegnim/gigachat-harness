/**
 * The Harness home a source launch resolves: the fork's own directory by
 * default, the caller's `DSH_HOME` when one is set.
 */

import { join } from 'node:path'
import { homedir } from 'node:os'
import { describe, expect, it } from 'vitest'
import { forkHomePath, resolveForkHome } from './fork-home.ts'

describe('forkHomePath', () => {
  it('uses roaming application data on Windows', () => {
    expect(forkHomePath({ APPDATA: join('C:', 'Users', 'user', 'AppData', 'Roaming') }, 'win32'))
      .toBe(join('C:', 'Users', 'user', 'AppData', 'Roaming', 'GigaChat Harness', 'home'))
  })

  it('falls back to the profile directory on Windows without APPDATA', () => {
    expect(forkHomePath({}, 'win32')).toBe(join(homedir(), 'AppData', 'Roaming', 'GigaChat Harness', 'home'))
  })

  it('uses Application Support on macOS', () => {
    expect(forkHomePath({}, 'darwin')).toBe(join(homedir(), 'Library', 'Application Support', 'GigaChat Harness', 'home'))
  })

  it('uses XDG_CONFIG_HOME on Linux and falls back to ~/.config', () => {
    expect(forkHomePath({ XDG_CONFIG_HOME: '/xdg' }, 'linux')).toBe(join('/xdg', 'GigaChat Harness', 'home'))
    expect(forkHomePath({}, 'linux')).toBe(join(homedir(), '.config', 'GigaChat Harness', 'home'))
  })
})

describe('resolveForkHome', () => {
  it('honors an explicit DSH_HOME outside a Harness shell', () => {
    expect(resolveForkHome({ DSH_HOME: 'D:\\fork-home' }, 'win32')).toEqual({ home: 'D:\\fork-home', explicit: true })
  })

  it('ignores the home a Harness shell exports to its commands', () => {
    expect(resolveForkHome({
      DSH_HOME: 'C:\\Users\\user\\.dsh',
      DSH_SHELL: '1',
      DSH_SESSION_ID: 'session-1',
      XDG_CONFIG_HOME: '/xdg',
    }, 'linux')).toEqual({ home: join('/xdg', 'GigaChat Harness', 'home'), explicit: false })
  })

  it('still honors the fork override inside a Harness shell', () => {
    expect(resolveForkHome({
      DSH_HOME: 'C:\\Users\\user\\.dsh',
      DSH_SHELL: '1',
      DSH_SESSION_ID: 'session-1',
      GIGACHAT_HARNESS_HOME: 'D:\\fork-home',
    }, 'win32')).toEqual({ home: 'D:\\fork-home', explicit: true })
  })

  it('ignores a blank DSH_HOME', () => {
    expect(resolveForkHome({ DSH_HOME: '   ', XDG_CONFIG_HOME: '/xdg' }, 'linux'))
      .toEqual({ home: join('/xdg', 'GigaChat Harness', 'home'), explicit: false })
  })

  it('resolves the platform default when no home is named', () => {
    expect(resolveForkHome({}, 'darwin').explicit).toBe(false)
  })
})
