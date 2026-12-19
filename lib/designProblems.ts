// The practice problems for the whiteboard. Each has a starting diagram of the same name (see lib/boardShapes.ts).

export const PROBLEMS = {
  shortener: {
    label: 'URL shortener',
    ask: 'Turn long links into short ones, and send people who open a short link to the long one.',
    stats: [['Reads/sec', '4,000'], ['Writes/sec', '40'], ['Storage', '3 TB'], ['Redirect time', '< 100 ms']],
    hints: [['Making the short code', 'Count up and write the number in base 62, or hand each server its own block of numbers.'], ['Fast redirects', 'Most links are rarely opened. Cache the popular ones.'], ['Counting clicks', 'Don\'t make the redirect wait. Put each click on a queue.']],
    requirements: ['Make a short link for any URL', 'Opening it redirects in under 100 ms', 'Links can expire', 'Count how often each link is opened'],
    constraints: ['100 million new links a month', '100 reads for every write', 'Keep links for 5 years', 'Redirects must stay up if writing fails'],
  },
  chat: {
    label: 'Chat app',
    ask: 'Let people send messages one to one and in small groups, and get them right away.',
    stats: [['Daily users', '50M'], ['Messages/sec', '25,000'], ['Delivery time', '< 500 ms'], ['Group size', '200']],
    hints: [['Keeping connections', 'Each person holds one open WebSocket. Remember which server holds it.'], ['Message order', 'Number the messages in each chat, not across the whole app.'], ['People who are away', 'Save first, then deliver. Send what was missed when they return.']],
    requirements: ['One to one and group chats', 'Show who is online', 'Deliver messages sent while someone was away', 'Keep the history'],
    constraints: ['50 million people use it each day', 'A message arrives in under 500 ms', 'Groups have at most 200 people', 'No message is lost or shown out of order'],
  },
  feed: {
    label: 'News feed',
    ask: 'Show each person the newest posts from the people they follow.',
    stats: [['Daily users', '10M'], ['Feed loads/sec', '6,000'], ['Feed time', '< 200 ms'], ['Posts/sec', '300']],
    hints: [['Building the feed', 'Write each post into followers\' feeds ahead of time, so reading is cheap.'], ['Very popular people', 'For millions of followers, fetch their posts when the feed is read instead.'], ['Paging', 'Page by the last post seen, not by page number.']],
    requirements: ['Post text and pictures', 'Follow other people', 'Scroll the feed page by page', 'New posts show up within seconds'],
    constraints: ['10 million people use it each day', 'The feed loads in under 200 ms', 'Some people have millions of followers', 'Being a little behind is fine'],
  },
} as const;
export type ProblemId = keyof typeof PROBLEMS;
