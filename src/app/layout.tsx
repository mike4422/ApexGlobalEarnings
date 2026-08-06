// @ts-ignore - Next.js handles CSS imports, TS just doesn't recognize the type
import "./globals.css";
import { ReactNode } from "react";
import RootShell from "@/components/layout/RootShell";
import Script from "next/script";
import CookieBanner from "@/components/common/CookieBanner";


export const metadata = {
  title: "ApexGlobalEarnings | Smart Trading & Investment",
  description: "Premium trading investment platform for crypto, indices & metals.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      {/* ❗ No bg-bg here anymore – each shell controls its own background */}
      <body className="antialiased">
        <RootShell>{children}</RootShell>
        <CookieBanner />
        {/* ✅ NEW: Smartsupp Live Chat Script */}
        <Script id="smartsupp-chat" strategy="afterInteractive">
          {`
            var _smartsupp = _smartsupp || {};
            _smartsupp.key = '4cb45023b10487e2bd3bc434676b5338d579b1ca';
            window.smartsupp||(function(d) {
              var s,c,o=smartsupp=function(){ o._.push(arguments)};o._=[];
              s=d.getElementsByTagName('script')[0];c=d.createElement('script');
              c.type='text/javascript';c.charset='utf-8';c.async=true;
              c.src='https://www.smartsuppchat.com/loader.js?';s.parentNode.insertBefore(c,s);
            })(document);
          `}
        </Script>

        {/* <!--End of Tawk.to Script--> */}
      </body>
    </html>
  );
}


// <!--Start of Tawk.to Script-->
// <script type="text/javascript">
// var Tawk_API=Tawk_API||{}, Tawk_LoadStart=new Date();
// (function(){
// var s1=document.createElement("script"),s0=document.getElementsByTagName("script")[0];
// s1.async=true;
// s1.src='https://embed.tawk.to/6981ed806273081c3ac0d253/1jghofga9';
// s1.charset='UTF-8';
// s1.setAttribute('crossorigin','*');
// s0.parentNode.insertBefore(s1,s0);
// })();
// </script>
// <!--End of Tawk.to Script-->