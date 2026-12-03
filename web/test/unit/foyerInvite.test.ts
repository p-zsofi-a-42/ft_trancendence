import { describe, it, expect } from 'vitest'
import { parseFoyerInvite } from '../../app/utils/foyerInvite'

describe('parseFoyerInvite', () => {
  it('extracts the code from an invite message', () => {
    expect(parseFoyerInvite('Join my foyer! Use code: AB12cd')).toEqual([
      { type: 'text', text: 'Join my foyer! Use code: ' },
      { type: 'invite', code: 'AB12cd' },
    ])
  })

  it('leaves other messages as plain text', () => {
    for (const body of ['hello', 'Use code: AB12cd', 'Join my foyer! Use code: <b>x</b>']) {
      expect(parseFoyerInvite(body)).toEqual([{ type: 'text', text: body }])
    }
  })
})
