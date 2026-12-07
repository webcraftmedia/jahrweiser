import { describe, expect, it } from 'vitest'

import { singleLine } from './singleLine'

describe('singleLine', () => {
  it('turns line breaks of any kind into a single space', () => {
    expect(singleLine('bei Simone und Wolfgang\n in\nSeeheim')).toBe(
      'bei Simone und Wolfgang in Seeheim',
    )
    expect(singleLine('Probe\r\nBcc: x@example.org')).toBe('Probe Bcc: x@example.org')
  })

  it('collapses tabs and repeated spaces, as the calendar shows them', () => {
    expect(singleLine('Theater\t AG   Probe')).toBe('Theater AG Probe')
  })

  it('trims both ends', () => {
    expect(singleLine('  \nFilmabend\n ')).toBe('Filmabend')
  })

  it('leaves a clean title alone', () => {
    expect(singleLine('Premiere "Drei Schwestern"')).toBe('Premiere "Drei Schwestern"')
  })
})
