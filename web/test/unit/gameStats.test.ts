import { describe, it, expect } from 'vitest'
import {
  deriveNews,
  plannedSpending,
  rankStandings,
} from '../../app/utils/gameStats'

const point = (roundIndex: number, customers: number, price: number, capital = 100_000) => ({
  roundIndex,
  capital,
  customers,
  quality: 10,
  price,
  valuation: customers * price * 12 * 5,
})

const company = (id: number, name: string, history: ReturnType<typeof point>[]) => ({
  id,
  userId: id,
  name,
  color: '#ef4444',
  history,
  player: { id, name: `player${id}` },
})

const standings = (companies: ReturnType<typeof company>[]) => ({
  idCode: 'ABC123',
  nRounds: 5,
  seedCapital: 100_000,
  companies,
})

describe('rankStandings', () => {
  it('ranks by valuation and reports rank changes', () => {
    const s = standings([
      company(1, 'Alpha', [point(0, 0, 1000), point(1, 10, 1000)]),
      company(2, 'Beta', [point(0, 0, 1000), point(1, 20, 1000)]),
    ])
    const ranked = rankStandings(s)
    expect(ranked.map((c) => c.label)).toEqual(['Beta', 'Alpha'])
    expect(ranked[0]!.rank).toBe(1)
    expect(ranked[0]!.previousRank).toBe(2) // tie at the start: capital ties, stable order
    expect(ranked[1]!.previous?.roundIndex).toBe(0)
  })

  it('falls back to the player name for unnamed companies', () => {
    const c = company(1, '', [point(0, 0, 1000)])
    expect(rankStandings(standings([c]))[0]!.label).toBe('player1')
  })
})

describe('deriveNews', () => {
  it('reports an overtake, a price cut and customer growth, newest round first', () => {
    const s = standings([
      company(1, 'Alpha', [point(0, 0, 1000), point(1, 20, 1000), point(2, 20, 800)]),
      company(2, 'Beta', [point(0, 0, 1000), point(1, 10, 1000), point(2, 40, 1000)]),
    ])
    const news = deriveNews(s)
    const texts = news.map((n) => n.text)
    expect(texts).toContain('Beta overtook Alpha.')
    expect(texts).toContain('Alpha cut its price from 1,000€ to 800€.')
    expect(texts).toContain('Beta won 30 customers and now serves 40.')
    expect(news[0]!.round).toBe(2)
    expect(news[news.length - 1]!.round).toBe(1)
  })

  it('gives a start hint and no round news before the first round closed', () => {
    const s = standings([company(1, 'Alpha', [point(0, 0, 1000)])])
    const news = deriveNews(s, 1)
    expect(news).toHaveLength(1)
    expect(news[0]!.id).toBe('hint-0-start')
  })

  it('warns about low capital only for the own company', () => {
    const s = standings([
      company(1, 'Alpha', [point(0, 0, 1000), point(1, 5, 1000, 5_000)]),
    ])
    expect(deriveNews(s, 1).some((n) => n.id.endsWith('-cash'))).toBe(true)
    expect(deriveNews(s).some((n) => n.id.endsWith('-cash'))).toBe(false)
  })
})

describe('plannedSpending', () => {
  it('adds fixed costs, staff and marketing', () => {
    expect(
      plannedSpending({
        nDevelopers: 1,
        nSalespeople: 2,
        nSupport: 0,
        marketing: 5_000,
      } as never),
    ).toBe(10_000 + 3 * 15_000 + 5_000)
  })
})
