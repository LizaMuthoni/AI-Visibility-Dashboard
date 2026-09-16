import { redirect } from "next/navigation";

// The dashboard is now the default landing page when the app opens (was the
// marketing homepage - preserved at /home). See app/home/page.tsx.
export default function RootPage() {
  redirect("/overview?category=cloudinary");
}
