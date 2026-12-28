/**
 * "Place the pictures" beside a draft's body: puts in the mini pictures that
 * were made with the cover, each beside the paragraph it draws. It is shown
 * only while there are some to place, and nothing is saved until the owner
 * presses Save.
 */
import React from 'react';
import { Images } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { picturesToPlace, placePictures } from '@/lib/placePictures';

/**
 * @param {{
 *   body: string,
 *   pictures?: { imageUrl: string, after: string, align: string, caption?: string }[],
 *   onChange: (body: string) => void,
 * }} props
 */
export default function PlacePicturesButton({ body, pictures, onChange }) {
  const count = picturesToPlace(body, pictures).length;
  if (!count) return null;
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="gap-1"
      onClick={() => onChange(placePictures(body, pictures).text)}
    >
      <Images className="h-4 w-4" /> Place the pictures ({count})
    </Button>
  );
}
