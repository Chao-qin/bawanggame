import { describe, expect, it } from 'vitest'
import { CircleInputError, createComment, createPost, POSTS_MAX, summarize, TEXT_MAX, trim } from '../src/circle/circle.js'

const author = { id: 'u_testdevice01', name: '阿潮', avatar: 'knight' }

describe('游戏圈 post validation', () => {
  it('keeps the text, author and attached game', () => {
    const post = createPost({ author, text: '  黄金矿工真好玩  ', game: { key: 'flash:gold-miner', name: '黄金矿工', icon: '/flash-icons/gold-miner.svg' } })
    expect(post.text).toBe('黄金矿工真好玩')
    expect(post.author).toEqual(author)
    expect(post.game?.name).toBe('黄金矿工')
    expect(post.likes).toEqual([])
    expect(post.comments).toEqual([])
  })

  it('rejects empty text, over-long text and a bad author id', () => {
    expect(() => createPost({ author, text: '   ' })).toThrow(CircleInputError)
    expect(() => createPost({ author, text: 'a'.repeat(TEXT_MAX + 1) })).toThrow(CircleInputError)
    expect(() => createPost({ author: { id: 'x', name: '阿潮' }, text: 'hi' })).toThrow(CircleInputError)
  })

  it('only accepts a same-origin or https icon', () => {
    const post = createPost({ author, text: 'hi', game: { key: 'k', name: 'G', icon: 'javascript:alert(1)' } })
    expect(post.game?.icon).toBeUndefined()
  })
})

describe('游戏圈 comments and feed summary', () => {
  it('summarises counts without leaking the like list', () => {
    const post = createPost({ author, text: 'hi' })
    post.likes = ['u_a', 'u_b']
    post.comments.push(createComment({ author, text: ' 说得好 ' }))
    const viewed = summarize(post, 'u_a')
    expect(viewed.likes).toBe(2)
    expect(viewed.liked).toBe(true)
    expect(viewed.comments).toBe(1)
    expect(viewed.mine).toBe(false)
    expect(summarize(post, author.id).mine).toBe(true)
    expect(Object.hasOwn(viewed, 'likesList')).toBe(false)
  })

  it('keeps only the newest posts', () => {
    const posts = Array.from({ length: POSTS_MAX + 5 }, (_, index) => createPost({ author, text: `p${index}` }))
    expect(trim(posts)).toHaveLength(POSTS_MAX)
  })
})