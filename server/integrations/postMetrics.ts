import { providerJson } from './http';
import type { ProviderRequestContext, StoredSocialConnection } from './types';

export type PostMetric = {
  id: string; title: string; publishedAt: string; format: string;
  likes?: number; comments?: number; views?: number; shares?: number;
};
type Row = Record<string, unknown>;
const rows = (value: unknown): Row[] => {
  if (!Array.isArray(value)) throw new Error('SOCIAL_POST_LIST_INVALID');
  return value.slice(0, 10).filter(item => item && typeof item === 'object');
};
function count(value: unknown) {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : undefined;
}
function post(row: Row, date: unknown, title: unknown, format: unknown, metrics: Row): PostMetric[] {
  const time = typeof date === 'number' ? date * 1000 : Date.parse(String(date));
  if (typeof row.id !== 'string' || !/^[\w-]{1,128}$/.test(row.id) || !Number.isFinite(new Date(time).getTime())) return [];
  const counters = Object.fromEntries(Object.entries(metrics).filter(([,v]) => count(v) !== undefined).map(([k,v]) => [k,count(v)]));
  if (!Object.keys(counters).length) return [];
  return [{ id: row.id, title: typeof title === 'string' ? title.replace(/https?:\/\/\S+/gi,'').replace(/\s+/g,' ').trim().slice(0,100) : '',
    publishedAt: new Date(time).toISOString(), format: String(format || 'post').slice(0,32), ...counters }];
}

// Read only the authenticated account's first page. Never follow provider-supplied URLs.
export async function collectPosts(ctx: Pick<ProviderRequestContext,'fetch'|'signal'>, token: string,
  account: Pick<StoredSocialConnection,'provider'|'providerAccountId'|'providerMetadata'|'scopes'>): Promise<PostMetric[] | undefined> {
  const { provider, providerAccountId: id, scopes } = account;
  if (!/^[\w-]+$/.test(id)) return;
  const request = (url: string, body?: string) => providerJson<Row>(ctx.fetch, url, {
    signal: ctx.signal, redirect:'error', retryTransient:false, headers: { Authorization:'Bearer ' + token,
      ...(body ? {'Content-Type':'application/json'} : {}) }, ...(body ? { method:'POST', body } : {}),
  });
  if (provider === 'youtube') {
    const api = 'https://www.googleapis.com/youtube/v3/';
    const channel = rows((await request(api + 'channels?part=contentDetails&id=' + id)).items).find(c => c.id === id);
    const playlist = (channel?.contentDetails as {relatedPlaylists?:{uploads?:string}})?.relatedPlaylists?.uploads;
    if (!playlist) throw new Error('SOCIAL_UPLOADS_UNAVAILABLE');
    const list = await request(api + 'playlistItems?part=contentDetails&maxResults=10&playlistId=' + encodeURIComponent(playlist));
    const ids = rows(list.items).map(item => (item.contentDetails as Row)?.videoId).filter(v => typeof v === 'string' && /^[\w-]+$/.test(v));
    if (!ids.length) return [];
    const videos = await request(api + 'videos?part=snippet,statistics,status&id=' + ids.join(','));
    return rows(videos.items).flatMap(v => {
      const info = v.snippet as Row, stats = v.statistics as Row;
      if (!ids.includes(v.id) || info?.channelId !== id || (v.status as Row)?.privacyStatus !== 'public') return [];
      return post(v, info.publishedAt, info.title, 'video', { likes:stats?.likeCount, comments:stats?.commentCount, views:stats?.viewCount });
    });
  }
  if (provider === 'tiktok' && scopes.includes('video.list')) {
    const data = await request('https://open.tiktokapis.com/v2/video/list/?fields=id,title,create_time,view_count,like_count,comment_count,share_count', JSON.stringify({max_count:10}));
    return rows((data.data as Row)?.videos).flatMap(v => post(v,v.create_time,v.title,'video',
      {likes:v.like_count, comments:v.comment_count, views:v.view_count, shares:v.share_count}));
  }
  const graph = 'https://graph.facebook.com/' + (process.env.META_GRAPH_VERSION || 'v23.0') + '/' + id;
  if (provider === 'instagram') {
    const base = account.providerMetadata.login === 'instagram' ? 'https://graph.instagram.com/' + (process.env.META_GRAPH_VERSION || 'v23.0') + '/me' : graph;
    return rows((await request(base + '/media?limit=10&fields=id,caption,timestamp,media_type,like_count,comments_count')).data)
      .flatMap(v => post(v,v.timestamp,v.caption,v.media_type,{likes:v.like_count,comments:v.comments_count}));
  }
  if (provider === 'facebook') {
    const total = (v: unknown) => (v as {summary?:Row})?.summary?.total_count;
    return rows((await request(graph + '/published_posts?limit=10&fields=id,created_time,message,reactions.limit(0).summary(total_count),comments.limit(0).summary(total_count)')).data)
      .flatMap(v => post(v,v.created_time,v.message,'post',{likes:total(v.reactions),comments:total(v.comments)}));
  }
  if (provider === 'x' && scopes.includes('tweet.read') && process.env.X_POST_ANALYTICS_ENABLED === 'true') {
    const data = await request('https://api.x.com/2/users/' + id + '/tweets?max_results=10&exclude=retweets,replies&tweet.fields=created_at,public_metrics,author_id');
    return rows(data.data).filter(v => v.author_id === id).flatMap(v => {
      const m = v.public_metrics as Row;
      return post(v,v.created_at,v.text,'post',{likes:m?.like_count,comments:m?.reply_count,views:m?.impression_count,shares:m?.retweet_count});
    });
  }
  if (provider === 'threads' && scopes.includes('threads_manage_insights')) {
    const api = 'https://graph.threads.net/' + (process.env.THREADS_GRAPH_VERSION || 'v1.0') + '/';
    const list = await request(api + id + '/threads?limit=4&fields=id,text,timestamp,media_type');
    const results = await Promise.allSettled(rows(list.data).slice(0,4).filter(v => typeof v.id === 'string' && /^\d+$/.test(v.id)).map(async v => {
      const data = await request(api + v.id + '/insights?metric=views,likes,replies,reposts');
      const m = Object.fromEntries(rows(data.data).map(r => [String(r.name), (r.values as Row[])?.[0]?.value]));
      return post(v,v.timestamp,v.text,v.media_type,{likes:m.likes,comments:m.replies,views:m.views,shares:m.reposts});
    }));
    if (results.length && results.every(r => r.status === 'rejected')) throw new Error('SOCIAL_INSIGHTS_UNAVAILABLE');
    return results.flatMap(r => r.status === 'fulfilled' ? r.value : []);
  }
}
