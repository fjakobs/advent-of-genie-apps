# Day 8 — Prompts

Everything typed into Genie app builder while building `gaoc-day16`, in order. The full chat, including the builder's replies and tool calls, is in [`conversation.json`](conversation.json).

## 2026-12-06 10:18 UTC

_Attached: [`advent-of-genie-design-system.txt`](<../shared/advent-of-genie-design-system.txt>), [`image-generation.md`](<../shared/image-generation.md>)_

Build an app called **Christmas Party Fitting Room**, an AI-powered personal wardrobe and virtual fitting room for everyday fashion and special occasions.

- **Profile:** Upload a high-quality full-body photo of yourself.  
- **Wardrobe:** Photograph yourself wearing individual clothing items. Automatically categorize them and create a visual wardrobe of tops, pants, skirts, dresses, jackets, shoes and accessories.  
- **Hairstyles:** Create a personal hairstyle library. Allow multiple reference photos from different angles per hairstyle, including front, side and back.  
- **Fitting room:** Display a large picture of the user in the center. Allow users to drag and drop clothing items onto themselves and select a hairstyle.  
- **AI generation:** Generate realistic images of the user wearing the selected clothes and hairstyle. Preserve their identity, body proportions and clothing details as accurately as possible.  
- **Surprise Me:** Let AI create and visualize matching outfits using the user's own wardrobe and hairstyles. Allow users to lock individual items and regenerate the rest.  
- **AI stylist:** Provide personalized styling advice and outfit suggestions based on occasions, seasons, colors and personal preferences.  
- **Discover:** Scroll through AI-generated outfits, like them and revisit previous looks.  
- **Favorites:** Save complete outfits, including hairstyles, to a personal lookbook.

Persist all wardrobe items, hairstyle references, generated outfits and favorites. Keep personal photos private and deletable.

Create a clean, elegant, mobile-friendly fashion interface inspired by modern fashion magazines and Pinterest, with subtle Christmas accents. Prioritize large images, intuitive interactions and smooth transitions over text-heavy screens.

## 2026-12-06 10:18 UTC

fix the app and then continue

## 2026-12-06 10:53 UTC

make it look a bit more fashion shopping style

## 2026-12-06 10:58 UTC

_Attached: [`Screenshot 2026-12-06 at 11.34.57.png`](<attachments/Screenshot 2026-12-06 at 11.34.57.png>)_

keep the header but you may deviate from the main theme design. take this as inspiration for styling (not for content)

## 2026-12-06 11:14 UTC

i don't like the rounded borders. I'd prefer a cleaner design

## 2026-12-06 11:16 UTC

/deploy

## 2026-12-06 11:18 UTC

upload fotos should also support taking a picture with the camera

## 2026-12-06 11:40 UTC

add post processing after uploading each picture to make it look like in a fashion shopping site. Also allow for uploading multiple full body pictures - there i also want post processing. add an option to configure the background

## 2026-12-06 11:40 UTC

also apply post processing of already uploaded pictures in this app

## 2026-12-06 20:50 UTC

Show processing progress in the fitting room
