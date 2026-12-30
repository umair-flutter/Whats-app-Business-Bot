# Demo video aur dukaan par pitch

Tested on 31 Dec 2026: poora Urdu order Simulator mein chala (order #1001, PKR 2,049) aur foran Orders board par aa gaya.

## 1. Demo chalana (har dafa)

1. Docker Desktop kholein.
2. PowerShell mein ye 3 commands chalayein:

```powershell
docker start wabot-pg
```

```powershell
cd "D:\automation startup\Whats app Business Bot\bot"; npm run dev
```

Doosri PowerShell window mein:

```powershell
cd "D:\automation startup\Whats app Business Bot\inbox"; npm run dev
```

3. Browser mein http://localhost:3000 kholein aur jis business ka demo dikhana hai us ka login daalein (neeche table). Ye sab sirf demo accounts hain.

## 1b. Har business ke liye alag demo shop

| Kis dukaan par dikhana hai | Demo shop | Login | Password | Bot kya karta hai |
|---|---|---|---|---|
| Restaurant, cafe, bakery | Pizza Point | `owner@pizzapoint.test` | `pizza1234` | Menu, cart, delivery, order |
| Pharmacy | Al-Shifa Pharmacy | `owner@pharmacy.test` | `pharmacy1234` | Dawai aur baby care ka order, delivery fee, 24/7 |
| Laundry, dry cleaner | FreshPress Laundry | `owner@laundry.test` | `laundry1234` | Kapre chunna (per piece), ghar se pickup aur delivery |
| Salon, parlour, clinic | Glow Studio Salon | `owner@salon.test` | `salon1234` | Service chunna, tareekh aur waqt, booking confirm |

- Business badalne ke liye inbox se sign out karein aur doosre login se andar jayein. Simulator khud us business ka ban jata hai.
- Pharmacy, laundry aur salon 24 ghante "khule" hain, is liye raat ko bhi demo mein "hum band hain" nahi aata.
- **"Ask a question" abhi kaam nahi karta**, kyunke `.env` mein AI key nahi hai. Naye teeno shops mein ye button chhupa diya hai. Pizza Point ke demo mein us par click na karein.
- Ye 3 shops dobara banane hon (naya database), to `bot` folder mein chalayein:

```powershell
npm run db:seed-demos
```

- Qeematein demo ke liye andaaze hain. Pilot client ki asal qeematein **Catalog** mein daalein.

## 1c. Phone par online demo (laptop ke baghair)

- Link: **https://whatsapp-business-bot-inbox.vercel.app** (phone ke browser mein kholein, phir **Simulator**).
- Login wahi emails hain jo upar table mein hain, lekin **password woh hain jo aap ne Vercel mein rakhe**:
  - Pizza Point: `SEED_OWNER_PASSWORD`
  - Pharmacy, laundry, salon: `DEMO_PASSWORD`
- Code mein likhe purane passwords (`pizza1234` waghera) online kaam nahi karte. Ye jaan boojh kar hai, kyunke repo public hai.
- Bot server: `https://whatsapp-business-bot-api.vercel.app` (Vercel, free). Database: Neon (free, Vercel ke zariye).
- Dukaan mein jaane se pehle ek dafa demo khol lein, taake pehla jawab tez aaye.
- Naya deploy: repo ke root folder se `vercel deploy --prod`. Build khud tables aur demo shops bana deta hai.
- Inbox GitHub par `main` mein push karte hi khud deploy ho jata hai (Vercel project ka Root Directory `inbox` hai).
- Cart reminder jaise scheduled kaam online demo mein nahi chalte. Demo ke liye zaroorat nahi.
- Vercel ka free plan zaati kaam ke liye hai. Pehla paying client aaye to uska bot paid server par chalayein.

## 2. Recording se pehle

- **Simulator** page par number badlein, misal ke taur par `923331112222`, naam `Ali` rakhein aur **Reset customer** dabayein. Is se chat saaf hogi aur bot "Hi Ali" kahega.
- Din ke waqt record karein. Raat ko bot kehta hai "hum abhi band hain", jo video mein theek nahi lagta. Opening hours **Settings** mein badal sakte hain.
- Screen ko do hisson mein rakhein: baayein **Simulator**, daayein **Orders** board. Order dono taraf ek saath nazar aayega.
- Windows mein `Win + Alt + R` se recording shuru aur band hoti hai (Xbox Game Bar). Phone se screen ki video bhi chalegi.

## 3. 60 second ki video ka script

| Waqt | Screen par | Aap bolein (Urdu mein) |
|---|---|---|
| 0–5 s | Simulator, khali chat | "Ye aap ki dukaan ka WhatsApp hai. Customer ne 'hi' likha." |
| 5–15 s | Menu khulta hai, **Language → اردو** | "Bot foran jawab deta hai, Urdu mein bhi." |
| 15–30 s | Order now → Pizzas → Chicken Tikka → 1 | "Customer khud menu dekhta hai, qeemat PKR mein, aur cart mein daalta hai." |
| 30–40 s | Checkout → Delivery → pata likhein | "Delivery charges aur total khud ban jaate hain." |
| 40–50 s | Confirm → order #1001 | "Order confirm. Customer ko order number mil gaya." |
| 50–60 s | Orders board par naya order | "Aur aap ke staff ke saamne order foran aa gaya. Raat ko bhi koi message miss nahi hoga." |

Aakhir mein ek line: **"2 hafte free try karein. Aap ka naam, menu aur logo laga kar."**

## 4. Dukaan par pitch (30 second)

> "Aap ke WhatsApp par roz kitne order aate hain? Jab staff busy ho ya raat ho, to kuch messages miss ho jaate honge.
> Main ne ek WhatsApp bot banaya hai jo Urdu aur English mein menu dikhata hai, order leta hai aur aap ke staff ko foran bhej deta hai.
> Pehle 2 dukaano ke liye 2 hafte bilkul free. Pasand aaye to mahana fee, warna kuch nahi."

Phir phone par video dikhayein, ya laptop par Simulator khol kar unke saamne order karein.

## 5. Qeemat (andaza, pilot ke baad tay karein)

- Pakistan: setup PKR 25,000–50,000, mahana PKR 5,000–15,000. Ye andaza hai; pehle 2 pilot clients se seekh kar tay karein.
- Dubai / Saudi: README wali qeemat ($400–1,500 setup, $80–300 mahana) zyada munasib hai.
- Meta ki har conversation ki fee client ke apne WhatsApp Business account se jaati hai.

## 6. Pilot client mil jaye to

1. Client ka menu aur qeematein **Catalog** mein daalein, naam aur logo **Settings** mein.
2. Meta par app banayein aur test number lein (README ka "Meta setup").
3. Bot ko ek sasti VPS par HTTPS ke saath deploy karein (README ka "Deploy on a VPS").
4. 2 hafte baad nateeja dikhayein: kitne order aaye, kitne raat ko aaye.
