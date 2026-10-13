# Day 1 — Prompts

Everything typed into Genie app builder while building `aogc-day-1`, in order. The full chat, including the builder's replies and tool calls, is in [`conversation.json`](conversation.json).

## 2026-10-11 16:53 UTC

_Attached: [`advent-of-genie-design-system.txt`](../shared/advent-of-genie-design-system.txt), [`image-generation.md`](../shared/image-generation.md)_

Build a fun, festive AI-powered Christmas photo booth using Databricks AppKit.

Tagline: One photo. Zero fashion sense. Maximum Christmas magic.

Photo Booth

Users can upload a photo or take one with their camera.

Support individual and group photos.

Transform everyone into outrageous, hilariously over-the-top Christmas sweaters, placed in a festive holiday scene.

Preserve recognizable faces and identities.

Offer several Christmas scenes plus a random option.

Main action: 🎅 Ho Ho Holy Sweater!

Show playful loading messages and reveal the generated image.

Allow users to download or regenerate their creations.

My Photos

Automatically save generated images to persistent storage.

Show each user's personal photo history.

Allow users to view, download, publish, unpublish, and permanently delete their photos.

History must persist across sessions.

Wall of Christmas Shame

A shared gallery of voluntarily published creations.

Publishing requires explicit opt-in.

Everyone with app access can browse and download published photos.

Only owners can unpublish or delete their images.

Private photos must never be accessible to other users.

Design

Three main sections: Photo Booth, My Photos, Gallery.

## 2026-10-11 17:29 UTC

[appkit:lakebase] Lakebase SP pool initialized  
[appkit:lakebase] Lakebase OBO pool manager initialized  
error: OAuth: User is not authorized  
    at /workspace/app/node_modules/pg-pool/index.js:45:11

## 2026-10-11 18:15 UTC

add a bit more christmasy flashiness.

## 2026-10-11 18:19 UTC

generating an image is really slow. add a model selector and default to a faster model  
add more variation in the generated sweater. They all likke very similar  
the glow of the girland is cut off. fix it

## 2026-10-12 08:20 UTC

the project is called "Advent of Genie Apps" make sure it's used consistently

## 2026-10-12 08:22 UTC

/deploy

## 2026-10-12 13:55 UTC

I want even more variaty for the sweater. Come up with some more pre-baked prompts and randomly select it

## 2026-10-12 14:14 UTC

How are the images stored?
