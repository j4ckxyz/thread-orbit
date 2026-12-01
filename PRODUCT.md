# Orbit — Product overview

## Who it is for

Bluesky readers, journalists, researchers, and community builders who want to understand how a post travelled across the network—especially where the real side-conversations moved into quote posts rather than direct replies.

## The job

Given any Bluesky post URL or `at://` URI, reveal the full conversation radiating outward in a single glance:

- The original post anchored at the centre.
- Every direct reply and nested reply-to-reply arranged in an inner halo around it.
- Every quote post placed on its own concentric outer ring, ordered ascending by engagement, carrying its own replies as a miniature moon system.
- A ranked ledger and post inspector that turn the spatial map into a fast, keyboard-accessible reading tool without leaving the context of the whole thread.

## Success condition

1. A visitor pastes a Bluesky post URL (or opens a shared `?url=` link) and sees the centre post render in under half a second, with quote orbits streaming in under 3 seconds cold and under 300ms from cache.
2. In one look, the reader grasps whether the conversation stayed close in direct replies or fanned out into high-engagement quote posts, and can spot which quotes sparked their own sub-threads.
3. Clicking or keyboard-navigating any orbit opens the full post, its media, the transparent breakdown of its engagement score, and its nested reply tree, with canonical links back to `bsky.app`.
4. Quiet threads (0 direct replies, 0 replies on a quote) and busy threads (dozens of replies, hundreds of quotes, deleted/blocked posts) remain calm, honest, and overlap-free at both desktop (`1440×900`) and mobile (`390×844`) sizes.
