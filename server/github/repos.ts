import type { RemoteRepo } from '../../shared/types.js'
import type { Run } from '../exec.js'
import { ghGraphql } from './gh.js'

const QUERY =
  'query($owner: String!) { repositoryOwner(login: $owner) { repositories(first: 100, orderBy: {field: PUSHED_AT, direction: DESC}) { nodes { name url isPrivate isFork isArchived pushedAt pullRequests(states: OPEN) { totalCount } } } } }'

interface Data {
  repositoryOwner: {
    repositories: {
      nodes: Array<{
        name: string
        url: string
        isPrivate: boolean
        isFork: boolean
        isArchived: boolean
        pushedAt: string
        pullRequests: { totalCount: number }
      }>
    }
  } | null
}

export async function listRemoteRepos(run: Run, owner: string): Promise<RemoteRepo[]> {
  const data = await ghGraphql<Data>(run, QUERY, { owner })
  const nodes = data.repositoryOwner?.repositories.nodes ?? []
  return nodes.map((n) => ({
    owner,
    name: n.name,
    url: n.url,
    isPrivate: n.isPrivate,
    isFork: n.isFork,
    isArchived: n.isArchived,
    pushedAt: n.pushedAt,
    openPrs: n.pullRequests.totalCount,
    localPath: null,
  }))
}
