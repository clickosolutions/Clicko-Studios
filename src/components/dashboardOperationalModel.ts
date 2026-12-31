import type { Post } from '../types';
import { localDateKey } from '../utils/calendarDates';

function scheduledInRange(posts: Post[], workspaceId: string, from: number, until = Infinity) {
  const entries: { post: Post; time: number }[] = [];
  for (const post of posts) {
    if (post.workspaceId !== workspaceId || !post.scheduledAt) continue;
    if (post.status !== 'scheduled' && post.status !== 'approved') continue;
    const time = Date.parse(post.scheduledAt);
    if (time >= from && time < until) entries.push({ post, time });
  }
  return entries.sort((a, b) => a.time - b.time);
}

/** Uses the user's local access time. Early-morning hours remain part of the night period. */
export function dashboardGreeting(now = new Date()) {
  const hour = now.getHours();
  if (hour >= 5 && hour < 12) return 'Bom dia';
  if (hour >= 12 && hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

/** Read-only projection of the current local calendar week; never creates or reschedules content. */
export function dashboardWeek(posts: Post[], workspaceId: string, now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  const end = new Date(start);
  end.setDate(start.getDate() + 7);
  const today = localDateKey(now);
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    const key = localDateKey(date);
    return { date, key, today: key === today, posts: [] as Post[] };
  });
  for (const {post, time} of scheduledInRange(posts, workspaceId, start.getTime(), end.getTime())) {
    const mondayIndex = (new Date(time).getDay() + 6) % 7;
    days[mondayIndex].posts.push(post);
  }
  return days;
}

export function dashboardUpcoming(posts: Post[], workspaceId: string, now = new Date()) {
  return scheduledInRange(posts, workspaceId, now.getTime()).slice(0, 3).map(entry => entry.post);
}

/** Keep missing provider days as gaps rather than implying zero or inventing a trend. */
export function dashboardReachChart(points: Array<{ date: string; reach: number | null }>) {
  const sampled = points.slice(-14);
  const values = sampled.flatMap(point => typeof point.reach === 'number' && Number.isFinite(point.reach) ? [point.reach] : []);
  if (values.length < 2) return [];
  const maximum = Math.max(...values, 1);
  const minimum = Math.min(...values, 0);
  const range = Math.max(1, maximum - minimum);
  return sampled.map((point, index) => typeof point.reach === 'number' && Number.isFinite(point.reach)
    ? { x: 28 + index * (744 / (sampled.length - 1)), y: 142 - (point.reach - minimum) / range * 110, value: point.reach, date: point.date }
    : null);
}
