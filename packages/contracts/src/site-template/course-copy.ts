// The sample course's copy (PRD 99, part A): hypothetical examples only; two lessons link to the Fit for Business guide.
// The first lesson, the free one the home page sends visitors to, works its exercise through for two made-up businesses
// (each total the sum of its row); its oat milk table is also a picture, /site/course-scoring-sheet.webp, drawn from
// this file by apps/web/tests/demos/scoring-sheet.ts: draw it again after changing a score.
export type SampleLessonCopy = {
  /** Its address inside the course: lowercase words joined by single hyphens, 2–5 words. */
  slug: string;
  title: string;
  /** One sentence for search engines and the syllabus, under 160 characters. */
  description: string;
  /** Minutes it takes, a whole number from 4 to 12. */
  minutes: number;
  /** One or two sentences under the title: what the learner gets from it. */
  lead: string;
  /**
   * The lesson clip's voice-over (part B2), one caption each: 3 to 5 short
   * lines saying what the lesson says, nothing it doesn't.
   */
  narration: string[];
  /** The body as Markdown. */
  markdown: string;
};
export type SampleModuleCopy = { title: string; lessons: SampleLessonCopy[] };

export const sampleCourseCopy = {
  title: "Zero to One Growth for Challenger Brands",
  // Under 160 characters.
  summary:
    "A practical course for founders and small teams at challenger brands: win the right customer, give them a reason to switch and grow on a small budget.",
  // 2–3 short paragraphs of Markdown for the course page's intro.
  about: `You're the smaller company in a market someone else leads. They have the budget, the brand and the shelf space. You have focus, speed and the freedom to serve one kind of customer far better than anyone else. This course is about using those.

It has three modules of short lessons. The first helps you choose the customer you can win and learn what makes them switch. The second turns that into a price and an offer worth switching for. The third gives you growth loops a team of two or three can run every week, and a way to check each one pays for itself.

Every lesson ends with an exercise you can finish in under an hour. The worked examples use made-up small brands to show the thinking; they aren't case studies or promises. The first module is free to read.`,
  // 4–5 outcomes, each starting with a verb, under 90 characters: "what you'll be able to do".
  outcomes: [
    "Choose the customer segment you can win first, and explain why",
    "Run switch interviews that show why customers leave the market leader",
    "Set a price from the value you create, not from the leader's price list",
    "Build an offer that makes switching to you feel safe and worth the effort",
    "Run a referral or content loop and check how quickly it pays back",
  ],
  // 4–5 questions and answers a buyer would ask. Nothing about refunds, certificates or prices.
  faq: [
    {
      question: "How long does it take?",
      answer:
        "The eleven lessons take about an hour and a half to read, and each ends with an exercise you can do in under an hour. You could read it in a weekend, but a lesson a day leaves time to run the exercises properly.",
    },
    {
      question: "Who is it for?",
      answer:
        "Founders and small marketing teams at a company taking on a bigger, established competitor. It assumes you have a product and at least a few customers, and want the next stage of growth to be deliberate rather than lucky.",
    },
    {
      question: "What does it cost to run the growth loops?",
      answer:
        "Mostly time. The referral and content loops are designed for a team of two or three using email, a spreadsheet and your website. Any referral reward is a cost you set yourself, and the last lesson shows how to check it pays back.",
    },
    {
      question: "Does it work for B2B companies?",
      answer:
        "Yes. The examples move between a brand selling to cafés and a small software business on purpose. Interviews, value-based pricing and referral loops work the same way in B2B; longer sales cycles just mean each test needs longer to read.",
    },
    {
      question: "What happens after I finish?",
      answer:
        "You'll have a chosen customer, a positioning line, an offer and at least one loop with its numbers. If you want to go further on the numbers behind growth, the store's guide Fit for Business covers unit economics, pricing and positioning in more depth.",
    },
  ],
  // What the completion screen says: a heading under 60 characters and one or two sentences.
  completion: {
    heading: "That's the course. Now keep the loop turning.",
    text: "You have the pieces: a customer to win, an offer worth switching for and a loop to run. Book half an hour each week to update your numbers and choose the next test.",
  },
  modules: [
    {
      title: "Find the customer you can win",
      lessons: [
        {
          slug: "pick-the-customer-first",
          title: "Pick the customer you can win first",
          description:
            "Why a challenger should start with one narrow group of customers, and how to score segments and choose one, with two worked examples.",
          minutes: 12,
          lead: "The leader serves everyone adequately. You can serve one group better than anyone. This lesson helps you choose which group, on evidence rather than hope.",
          narration: [
            "The market leader serves everyone adequately. You can serve one group better than anyone.",
            "It's built for the middle of the market, so the customers at its edges are under-served. That's your opening.",
            "Score each segment you could sell to on pain, fit, reach, value and word of mouth.",
            "The oat milk brand's coffee shops come top, but it checks it can name ten of them before it chooses.",
            "Then look at the customers you have: your best segment is often already there, waiting for a name.",
          ],
          markdown: `## Why narrow wins

A market leader is built to serve the middle of the market. Its product, pricing and sales team are tuned for the biggest group of buyers, and that's exactly why it can't serve everyone well. At the edges are customers it under-serves: their needs are too specific, too small or too awkward for a large company to prioritise.

That's your opening. A challenger that tries to win the whole market spreads a small budget thin and ends up as a cheaper, less trusted copy of the leader. A challenger that picks one group and serves it far better builds a base of customers who talk about it, then uses that base to move into the next group.

Choosing narrow feels risky because the group looks small. It's less risky than the alternative, which is being slightly better for everyone and remarkable to no one.

## Score the segments you could serve

Say you sell oat milk to cafés. You could sell to chains, independent coffee shops, offices, bakeries or delis. They all buy oat milk, but not for the same reasons.

Score each segment on five questions, from 1 (poorly) to 5 (well):

- **Pain:** how badly does their current option let them down?
- **Fit:** how much better is your product for them specifically?
- **Reach:** can you find and talk to them cheaply?
- **Value:** will they pay enough, and keep buying?
- **Word of mouth:** do they know each other and compare notes?

Add the five scores for a total out of 25. Copy this table into a doc or sheet:

| Segment | Pain | Fit | Reach | Value | Word of mouth | Total |
| --- | --- | --- | --- | --- | --- | --- |
|  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |

Don't treat the total as the answer. Treat it as a way to have an honest argument with yourself or your co-founder. If a segment wins on the total but you can't name ten real people in it, it isn't ready.

## Two worked examples

Both businesses are made up, and so are their scores. What's worth copying is the reason behind each number.

### The oat milk brand

Chains score high on value but low on reach and fit: they buy centrally, on price, through a procurement process. Independent coffee shops score high on pain (say the leader's barista milk splits in their flat whites), high on word of mouth (baristas move between shops and talk) and reasonably on reach. Offices order steadily, but nobody there minds much which oat milk is in the fridge, and the person who orders it is hard to find. Bakeries and delis are easy to walk into, but coffee is a sideline for them.

| Segment | Pain | Fit | Reach | Value | Word of mouth | Total |
| --- | --- | --- | --- | --- | --- | --- |
| Chains | 2 | 2 | 1 | 5 | 1 | 11 |
| Independent coffee shops | 5 | 5 | 3 | 3 | 5 | 21 |
| Offices | 2 | 3 | 2 | 4 | 1 | 12 |
| Bakeries | 2 | 3 | 4 | 2 | 3 | 14 |
| Delis | 2 | 2 | 4 | 2 | 2 | 12 |

In a spreadsheet, a SUM in the Total column adds up each row, so the totals change as you argue over a score:

![The oat milk brand's scores in a spreadsheet: independent coffee shops total 21, bakeries 14, offices and delis 12 each, and chains 11. The selected total holds =SUM(B3:F3).](/site/course-scoring-sheet.webp)

Coffee shops come top by a long way, but the total still isn't the reason to choose them. The scores are the brand's own guesses, so it checks them against the rule above: it can name ten coffee shops within a short drive, and their baristas have already told it about split flat whites. Without those names, 21 would just be a guess with a number on it.

### The booking software team

Say a small team makes booking software. It could sell to physiotherapy clinics, hair salons or personal trainers.

| Segment | Pain | Fit | Reach | Value | Word of mouth | Total |
| --- | --- | --- | --- | --- | --- | --- |
| Physiotherapy clinics | 4 | 5 | 3 | 4 | 3 | 19 |
| Hair salons | 2 | 2 | 4 | 3 | 3 | 14 |
| Personal trainers | 3 | 3 | 4 | 1 | 4 | 15 |

In this example, clinics book each patient in for a course of sessions, which general booking tools handle badly, and they pay every month for years. Trainers are easier to reach and talk to each other more, but many pay little and stop within months. A 1 for value is hard to build on, whatever the total says.

## Check it against the customers you have

If you already have customers, sort them by segment and look for the group that bought fastest, complains least and refers most. Your best segment often already exists inside your customer list. You just haven't named it yet.

## Try this

1. List four to six segments you could sell to. Be specific: "independent coffee shops in cities", not "hospitality".
2. Score each one in the table, on your own first, then with a colleague. Write a few words beside each score saying why, as the examples above do.
3. For the top two, write down ten named businesses or people in each.
4. Pick one segment to focus on for the next three months, and write one sentence on why.`,
        },
        {
          slug: "find-the-switching-moment",
          title: "Find the moment they switch",
          description:
            "Use switch interviews, built on jobs to be done, to learn what made real customers leave their old option and choose yours.",
          minutes: 9,
          lead: "People rarely switch just because your product is better. They switch when something happens. Find that moment and you'll know where to show up and what to say.",
          narration: [
            "People rarely switch just because your product is better. They switch when something happens.",
            "Push and pull move them towards you. Anxiety and habit hold them where they are.",
            "Talk to five to eight people who switched to you recently. Ask for the story, not their opinions.",
            "Write down their exact words: they tell you when to show up and what to say.",
          ],
          markdown: `## The job, not the product

Jobs to be done is a simple idea: people "hire" a product to make progress in a particular situation. A café owner doesn't want oat milk. They want to serve a flat white that looks and tastes right to the customer who asked for oat, without slowing the queue.

Seen that way, your competition isn't only the leader. It's anything else the customer might hire for the same job, including doing nothing.

The most useful part of the idea for a challenger is the switch. Customers rarely shop around on a quiet Tuesday. Something triggers it: a complaint, a new hire, a price rise, a bad week. Four forces then decide whether they move:

- **Push:** what's wrong with the current option.
- **Pull:** what draws them to the new one.
- **Anxiety:** what worries them about changing.
- **Habit:** the comfort of what they already know.

A switch happens when push and pull outweigh anxiety and habit. Most marketing only talks about pull. Challengers often win by reducing anxiety instead.

## Run switch interviews

The best people to ask are those who recently switched to you, ideally in the last few months while they still remember the details. Talk to five to eight of them. Ask for the story, not their opinions:

1. When did you first think the old option wasn't working? What was happening that day?
2. What did you try or look at before us?
3. What nearly stopped you from switching?
4. What happened in the first week after you switched?

Keep asking "and then what?" until you can picture the scene. Opinions ("quality matters to us") are easy to give and hard to use. Stories tell you what actually happened.

Say the oat milk brand interviews six café owners. Four describe the same moment: a regular sent a drink back because the milk had split. Two mention a supplier rep who stopped visiting. Nobody mentions price first. That tells you when to show up (when a café is having quality problems), what to say (it doesn't split) and what matters less than you assumed.

Write down the customer's exact words. "I was embarrassed in front of a regular" is more useful than "quality is important to me", and it's copy you can use later.

## Try this

1. Pick five customers who switched to you in the last six months. If you don't have them yet, pick five people in your chosen segment who changed supplier recently.
2. Book 20-minute calls and ask the four questions above.
3. After each call, note the trigger, then one line each for push, pull, anxiety and habit.
4. Look for the trigger that comes up more than once. That's the moment to design your marketing around.`,
        },
        {
          slug: "why-customers-stay",
          title: "Learn why the leader's customers stay",
          description:
            "Map what the market leader does well, where it can't follow you, and the trade-off you can make that it won't.",
          minutes: 7,
          lead: "You won't beat the leader at its strengths. Find the trade-off it can't make, and build your case there.",
          narration: [
            "You won't beat the leader at its strengths, so start by being fair about what it does well.",
            "Trust, availability, convenience and price at scale keep its customers. Don't attack those head-on.",
            "Look for the trade-off it can't undo without hurting its main business.",
            "Write it as a pair: they're built for X, so they can't do Y. We're built for Z, so we can.",
          ],
          markdown: `## Respect what the leader does well

It's tempting to list everything wrong with the leader. Start with what it does well instead, because those are the reasons its customers stay. Usually it's some mix of trust (nobody gets blamed for choosing it), availability (it's everywhere), convenience (it's already set up) and price at scale.

Don't attack those head-on. If the leader is everywhere, you won't out-distribute it this year. If it's cheap because it's big, you won't out-price it for long.

## Find the trade-off it can't make

Every large company has made trade-offs to serve the middle of the market. Those trade-offs are your opening, because undoing them would hurt the leader's main business.

Ask three questions:

- **What does it do for everyone that your segment doesn't need?** That's cost and complexity you can strip out.
- **What does your segment need that would be unprofitable for the leader to provide?** Small orders, local delivery, a named person to call, a product tuned for one use.
- **What would the leader have to stop doing to copy you?** If the answer is "nothing", your edge won't last.

Back to the oat milk brand. Say the leader sells through wholesalers to keep its costs down, so cafés face a large minimum order and have no one to talk to. A challenger that delivers small weekly orders direct, with a barista who visits to help set up the steam wand, is doing something the leader could only copy by rebuilding its distribution. That's a gap you can defend.

A software example works the same way. Say the leading accounts package is built for firms with a finance team. A challenger built for sole traders can drop half the features and offer setup in ten minutes. The leader can't do that without annoying the customers who pay it most.

## Write it down as a pair

Put your answer in one line: they're built for X, so they can't do Y; we're built for Z, so we can.

If you can't fill that line in yet, go back to your switch interviews. The push your customers described is usually the leader's trade-off seen from the customer's side.

## Try this

1. Write down the four strongest reasons the leader's customers stay. Be fair.
2. Answer the three trade-off questions for your chosen segment.
3. Write your own version of the line: they're built for X, so they can't do Y; we're built for Z, so we can.
4. Read it to one customer and ask whether it's true for them. Change it if it isn't.`,
        },
        {
          slug: "write-a-positioning-line",
          title: "Write a positioning line you can test",
          description:
            "Turn your chosen customer, their switching moment and the leader's blind spot into one positioning line, then test it cheaply.",
          minutes: 8,
          lead: "Positioning is the choice of who you're for and why you're the better pick for them. Write it as one line, then find out whether it lands.",
          narration: [
            "Positioning is who you're for and why you're the better pick for them, in one line.",
            "It has four parts: who it's for, the moment they switch, the alternative and your difference.",
            "Test it before you rebuild anything: ten sales conversations, a split email or a landing page.",
            "Change it when the evidence says so, not when you're bored of it.",
          ],
          markdown: `## What positioning has to say

Positioning isn't a tagline. It's the context you set so the right customer understands, quickly, why you're worth considering. It has four parts, and the previous three lessons gave you each of them:

- **Who it's for:** the segment you chose.
- **The moment:** the trigger from your switch interviews.
- **The alternative:** what they'd use instead, usually the leader.
- **The difference:** the trade-off the leader can't make.

Put them together in a plain sentence first. For the oat milk brand: "For independent coffee shops tired of oat milk that splits, we make a barista oat milk that holds in every drink, delivered weekly in small orders, so you never have to remake a flat white."

It's long and a little clunky. That's fine: this is the internal version. It keeps everyone (whoever makes the product, whoever sells it, whoever writes the website) pointing the same way. The short version for your homepage comes from it, not the other way round.

## Test it before you rebuild anything

A positioning line is a guess until customers respond to it. Test it before you redo your packaging or your website. Small teams have cheap ways to do that:

- **Sales conversations.** Open your next ten calls or visits with the line and watch what happens. Do they lean in, ask a question or look blank?
- **Cold outreach.** Send two versions of a short email to two halves of a list from your chosen segment. Compare replies, not opens.
- **A landing page.** Put the line at the top of a simple page and send a small amount of targeted traffic to it. Count enquiries or sign-ups.

Say the oat milk brand emails 60 cafés with each version. One leads with "never splits", the other with "small weekly orders". The first gets 9 replies, the second 3. With numbers this small that isn't proof, but it's a strong hint about which problem to lead with, and it cost an afternoon.

Write down what you expect before each test. If you don't, every result will look like a win.

## When to change it

Change the line when the evidence says so, not when you're bored of it. You'll tire of your positioning long before your customers have heard it. Revisit it each quarter, or when you're ready to move into the next segment.

## Try this

1. Write your internal positioning sentence using the four parts above.
2. Write two short versions, each leading with a different part of your difference.
3. Choose one test: ten sales conversations, a split email or a landing page.
4. Write down which result would make you pick one version over the other, then run the test this week.`,
        },
      ],
    },
    {
      title: "A price and an offer worth switching for",
      lessons: [
        {
          slug: "price-on-value",
          title: "Price on the value you create",
          description:
            "Set your price from the value you create for the customer and the cost of their alternative, not from the leader's price list.",
          minutes: 9,
          lead: "Pricing below the leader feels like the safe challenger move. It's usually the expensive one. Learn to price on value and choose what you charge for.",
          narration: [
            "Pricing below the leader feels like the safe move. It's usually the expensive one.",
            "The leader has more room to cut, and a low price tells customers you're the lesser option.",
            "Work out what the customer's alternative costs them, and how much of that cost you remove.",
            "Then charge by a value metric: a unit that grows as the customer gets more out of you.",
          ],
          markdown: `## Why undercutting is a trap

When you're the smaller company, the reflex is to come in cheaper. It rarely works for long. The leader has more room to cut than you do, a low price tells customers you're the lesser option, and it leaves you too little margin to fund the growth loops in module three.

Price is part of your positioning. If your product solves a problem the leader doesn't, the right comparison isn't the leader's price. It's what the problem costs the customer.

## Work out the value

Start with the customer's alternative and what it costs them, in money and in time. Then estimate how much of that cost your product removes.

Say the oat milk brand charges the same per litre as the leader today. In the switch interviews, owners said they remake drinks most days when the milk splits. Say a café remakes four drinks a day, at about £1.20 each in ingredients and staff time, and opens every day. That's £4.80 a day, or roughly £1,750 a year, before counting the regular who doesn't come back.

If your milk removes most of that waste, you can charge more per litre than the leader and still save the café money. Say a café uses 20 litres a week. A 30p premium per litre costs it £6 a week, about £312 a year, against the waste it no longer has. You've moved the conversation from "why are you dearer?" to "what does this save me?"

Be conservative with these estimates, and use the customer's own figures where you can. A value case the customer doesn't believe is worse than none.

## Pick a value metric

A value metric is the unit you charge by. The best one grows as the customer gets more out of you. Per litre works for milk. For software it might be per seat, per location, per invoice sent or per booking taken.

Ask: when this customer gets more value from us, what number goes up? Charge by that. A rota app for gyms that charges per member of staff grows as each gym grows. One that charges a flat fee leaves money on the table with big gyms and feels expensive to small ones.

## Try this

1. Write down your customer's main alternative and what it costs them each week or month, including time and waste.
2. Estimate how much of that cost your product removes, using figures from your interviews.
3. Note the number that goes up when a customer gets more value from you. That's your candidate value metric.
4. Draft a price that leaves the customer clearly better off, quote it to your next three prospects and note how each one reacts.

[Go deeper: the full guide](/products/fit-for-business). Its "Price for value" chapter goes further on choosing a value metric, packaging your plans and raising your prices.`,
        },
        {
          slug: "build-an-offer",
          title: "Build an offer worth switching for",
          description:
            "Package your product into an offer that gives the right customer a clear reason to switch now, without leaning on discounts.",
          minutes: 8,
          lead: "A price is a number. An offer is everything the customer gets for it. Build one that makes switching an easy decision.",
          narration: [
            "A price is a number. An offer is everything the customer gets for it.",
            "Build it from your switch interviews: name the push, include the pull, answer the worry and make the first step small.",
            "Use discounts carefully. They teach customers your list price isn't real.",
            "Swap a discount for a bonus that makes switching less work.",
          ],
          markdown: `## A price isn't an offer

Two businesses can charge the same and make very different offers. The offer is the whole package: what's included, how it's delivered, what happens if something goes wrong and why now is a good time to act.

Challengers should spend more time on the offer than on the price, because the offer is where your trade-off shows up. The leader can match a number in a week. It can't easily match small weekly deliveries and a barista who comes to visit.

## Build it from the switch

Go back to your switch interviews. Each of the four forces gives you a piece of the offer:

- **Push:** name the problem directly. "Oat milk that doesn't split" earns the first look.
- **Pull:** include the thing customers said tipped them. If owners mentioned the barista's visit, make a visit part of every first order.
- **Anxiety:** answer the worry. The next lesson covers this in full.
- **Habit:** make the first step small. A trial case is easier to say yes to than a contract.

Say the oat milk brand's offer becomes: a first case delivered with a 30-minute visit to set up the steam wand and train whoever's on shift, then small weekly orders with no minimum and no contract. Nothing in it is a discount. Every part comes from something customers said.

The same works for software. Say a small team sells booking software to physiotherapy clinics. Its offer might be: we move your existing bookings across on a call, your patients get reminders from day one, and you can leave any month. Each line answers something a clinic owner worried about.

## Use discounts carefully

Discounts aren't always wrong, but they teach customers your list price isn't real, and they attract the buyers most likely to leave when the discount ends. If you use one, tie it to something you want in return, such as a first order, an annual commitment or a referral. Give it an end date and keep to it.

Often a better choice is a bonus that costs you little and matters a lot to them: moving their data for them, a setup visit, a spare case for busy weekends. It lowers the effort of switching without lowering what your product is worth.

## Try this

1. Write one line each for push, pull, anxiety and habit, taken from your interviews.
2. For each, write the part of your offer that answers it.
3. Replace any discount in your current offer with a bonus that lowers the effort of switching.
4. Write the whole offer in three sentences and read it to a customer. Ask what they'd change.`,
        },
        {
          slug: "make-switching-safe",
          title: "Make switching feel safe",
          description:
            "Lower the worry that stops customers leaving the leader, with trials, specific guarantees, help moving across and proof from people like them.",
          minutes: 7,
          lead: "Many lost deals aren't lost to the leader. They're lost to the customer's worry about changing. Here's how to make the switch feel safe.",
          narration: [
            "Many lost deals aren't lost to the leader. They're lost to the customer's worry about changing.",
            "Lower the risk: a small first step, a guarantee you can keep, the switching done for them, and proof from people like them.",
            "Aim each promise at a real fear from your interviews, not a vague satisfaction pledge.",
            "Only promise what you can deliver at the size you are now.",
          ],
          markdown: `## Anxiety is the quiet competitor

In your switch interviews, "what nearly stopped you?" probably drew the most interesting answers. That's anxiety, and it's specific: "what if it doesn't arrive on Saturday?", "what if my staff hate it?", "what if I lose my data?".

A challenger is, by definition, the riskier choice. Part of what the leader sells is safety. You can't out-brand that, but you can remove the specific risks one at a time.

## Four ways to lower the risk

- **Try before committing.** A trial, a sample or a first month with no contract. Make the first step small enough that a wrong decision costs little.
- **A guarantee you can keep.** Be specific: "if the milk splits in your machine, we'll replace the case and come in to sort it." A promise aimed at the actual fear does more than a vague satisfaction pledge.
- **Do the switching for them.** Move their data, set up the equipment, train the staff. Effort is a cost, and taking it away lowers the price of switching without touching your price.
- **Proof from people like them.** Not a famous logo, but a customer in the same segment, ideally nearby, who's happy to take a call. One café owner vouching to another does more than an ad.

For the oat milk brand, the biggest worry might be running out on a busy weekend. A promise of next-day delivery, plus a spare case left at the shop with the first order, answers that worry directly.

For a software tool, the worry is usually losing data or losing a week to setup. An offer to import everything on a call, with an export button they can see from day one, does the job. Knowing they can leave easily makes people more willing to start.

## Don't over-promise

Only promise what you can deliver at the size you are now. A guarantee you can't honour does more damage than having none. Start with the one or two fears that came up most in your interviews, answer those well, and add more as you grow.

Then put the answers where the worry appears: on the pricing page, in the first sales email, next to the sign-up button. Reassurance buried in a help page doesn't reach the person who's hesitating.

## Try this

1. List every worry your switch interviews surfaced, and group the duplicates.
2. Rank them by how often they came up.
3. For the top two, write a specific promise, trial or service that removes the risk.
4. Add both to your offer and your sales page, in the customer's own words where you can.`,
        },
      ],
    },
    {
      title: "Growth loops a small team can run",
      lessons: [
        {
          slug: "map-a-growth-loop",
          title: "Map a loop instead of a funnel",
          description:
            "See why growth loops suit small teams better than funnels, and map the one where each new customer brings in the next.",
          minutes: 8,
          lead: "A funnel needs fresh money at the top every month. A loop feeds itself. Learn to spot the loop already hiding in your business.",
          narration: [
            "A funnel needs fresh money every month. A loop feeds itself.",
            "A new customer arrives and takes an action. Others see it, and some of them become customers.",
            "A loop only turns as fast as its slowest step. Count the people at each step to see where it leaks.",
            "Ask your last ten customers how they first heard of you: the loop is often already there.",
          ],
          markdown: `## Funnels need feeding, loops compound

A funnel is a straight line: you pay to reach people, some of them become customers, and next month you start again. Stop paying and growth stops. That suits a leader with a big budget. It's hard going for a team of three.

A growth loop is a circle. A new customer does something that brings in the next one: they tell a friend, they create something others find, they invite a colleague. The output of one turn becomes the input of the next. Each turn can be small. What matters is that it keeps going.

## The parts of a loop

Every loop has the same four steps:

1. **A new customer arrives.**
2. **They take an action:** they order, use the product or share something.
3. **That action creates something others see:** a recommendation, a public page, an invitation, a carton on the café counter.
4. **Some of those people become customers,** and the loop turns again.

Say the oat milk brand looks at how it has actually grown. Baristas move between cafés. A barista who learned to use your milk at one shop asks for it at the next. That's a loop: new café, baristas trained, baristas move on, a new café asks for you. Nobody designed it, but it's there.

Once you've named a loop, you can make each step a little better. Train every barista properly. Give them an easy way to recommend you. Make it simple for a new café to order on a barista's word.

## Find the weakest step

A loop only turns as fast as its slowest step. Write down roughly how many people pass through each step in a month and you'll see where it leaks.

Copy this table into a doc or sheet:

| Step | What happens in your business | People this month | One change that would help |
| --- | --- | --- | --- |
| 1. New customers arrive |  |  |  |
| 2. They take the action |  |  |  |
| 3. Others see it |  |  |  |
| 4. Some become customers |  |  |  |

Rough numbers are fine. You're looking for the step where most people drop out, because improving that one speeds up the whole loop.

## Try this

1. Look at your last ten customers and find out how each one first heard of you.
2. Find the most common route that started with an existing customer. That's your loop.
3. Fill in the table with rough monthly numbers.
4. Choose one change to the weakest step and run it for four weeks.`,
        },
        {
          slug: "run-a-referral-loop",
          title: "Run a referral loop",
          description:
            "Design a referral loop that asks at the right moment, rewards both sides fairly and is simple enough to run by hand.",
          minutes: 8,
          lead: "Your happiest customers already recommend you now and then. A referral loop makes that happen on purpose, at the right moment, with a reason to bother.",
          narration: [
            "Your happiest customers already recommend you now and then. A referral loop makes it happen on purpose.",
            "Ask just after they get value, not in a footer nobody reads.",
            "Make it worth it for both sides. For most small brands, product works better than cash.",
            "Run it by hand first, with a spreadsheet and email, and send rewards within a week.",
          ],
          markdown: `## Ask at the right moment

Most referral programmes ask at the wrong time, usually in a footer nobody reads. The moment to ask is just after the customer gets value: the first week a café sends no drinks back, the day a software customer sends their first invoice, the second reorder.

Find that moment from your switch interviews and your own records. It's when the customer is most likely to think "I should tell someone about this".

## Make it easy and worth it for both sides

A referral loop works when both people get something:

- **The person referring** gets a reward that fits your product: credit, a free month, a free case. For most small brands, product works better than cash, because it costs you less than its face value and keeps the customer buying.
- **The person referred** gets a reason to act now: a free first delivery, or the setup help from your offer.
- **Both** need the steps to be simple. A personal link, a code or a reply to an email is enough to start.

Say the oat milk brand gives a free case to both cafés whenever one refers another that goes on to order. Say a case costs the brand £14 to make and deliver. Each new café then costs £28 in cases. If a café typically orders every week for months, that's a cost worth paying. The last lesson in this module shows you how to check that properly rather than assume it.

## Run it by hand first

You don't need referral software to begin. With a spreadsheet and email you can:

- send a personal message at the right moment, from a real person;
- log every referral and who it came from;
- send rewards within a week, so people see the loop working.

Running it by hand for a month teaches you what customers actually do: who refers, how they describe you, which reward they care about. Automate it once you know the loop works and the manual effort is slowing you down.

## Try this

1. Write down the moment your customers first get real value from you.
2. Choose a reward for each side and work out what one successful referral costs you.
3. Pick your ten happiest customers and send each one a personal referral ask at that moment.
4. Track who refers, who orders and how long it takes, in a simple sheet.`,
        },
        {
          slug: "run-a-content-loop",
          title: "Run a content loop",
          description:
            "Turn the questions your customers ask into content that brings in new customers, whose own questions feed the next piece.",
          minutes: 8,
          lead: "Your customers ask the same questions your future customers are searching for. A content loop turns your answers into a way to be found.",
          narration: [
            "Your customers ask the same questions your future customers are searching for.",
            "Answer them in public. People searching find you, some become customers, and they ask new questions.",
            "The questions are already in your sales calls, support emails and switch interviews.",
            "Keep it small and regular: one useful answer a week, written from a real question.",
          ],
          markdown: `## Questions in, customers out

A content loop works like this. Customers and prospects ask questions. You answer them in public. People searching for those answers find you. Some of them become customers, and they ask new questions. Each turn gives you more to write about and more ways to be found.

It suits challengers because it rewards specific knowledge over budget. The leader writes for everyone. You can write for your segment, about the exact problems they have, in the words they use.

## Where the questions come from

You already have more topics than you can use. Look in:

- sales calls, for the questions people ask before they buy;
- support emails, for the questions they ask after;
- your switch interviews, especially the triggers and the worries;
- the things you find yourself explaining to every new customer.

Say the oat milk brand keeps hearing "why does oat milk split in coffee?" and "how do I steam oat milk for latte art?". Those are things café owners and baristas look up. A clear, honest answer to each, with a short video from the barista who does the setup visits, is useful whether or not the reader buys. Some of them will.

Write in the customer's words. If they say "splits", don't title the piece "Managing protein stability in plant-based milk".

## Keep it small and regular

A team of two can't run a magazine. You can run one loop: one useful answer a week, written from a real question, published where your segment looks, such as your site, a newsletter or the forum or group they already use. End each piece with an easy way to ask the next question, and keep a running list of what people ask.

Judge it over months, not weeks. Content loops start slowly, and old pieces keep working after you've moved on. Track which pieces lead to enquiries or orders, and write more like those.

## Try this

1. Collect twenty real questions from sales calls, support and your interviews.
2. Group them, and pick the three that come up most often.
3. Spend under an hour writing a plain, useful answer to the first one, in the customer's words.
4. Publish it, send it to five customers who asked something similar, and add the questions they reply with to your list.`,
        },
        {
          slug: "check-each-loop-pays",
          title: "Check each loop pays for itself",
          description:
            "Work out what each new customer costs you, what they earn you each month and how long the cost takes to pay back, so you know which loop to feed.",
          minutes: 9,
          lead: "A loop that brings in customers at a loss isn't growth. Three numbers tell you which loops to feed and which to fix.",
          narration: [
            "A loop that brings in customers at a loss isn't growth.",
            "Work out three numbers for each loop: what a customer costs to win, their monthly margin, and the months it takes to pay back.",
            "Payback is the one to watch. Every month it takes is a month your cash is tied up.",
            "Short payback and cash to spare: feed the loop. Long payback: fix its weakest step first.",
          ],
          markdown: `## Three numbers that matter

You don't need a finance team to know whether a loop works. You need three numbers, worked out for each loop:

- **Customer acquisition cost (CAC):** everything you spent to win customers through this loop, divided by the number it brought in. Include rewards, ads, tools and a fair share of your team's time.
- **Monthly margin per customer:** what a customer pays you each month, minus the cost of serving them (product, delivery, support).
- **Payback:** how many months of margin it takes to earn back the CAC. Divide CAC by monthly margin.

Payback is the one to watch. A small team has limited cash, and every month a customer takes to pay back is a month that cash is tied up.

You'll also hear about lifetime value (LTV): monthly margin multiplied by how long customers stay. It matters, but until you've watched customers for a year or two it's a guess. Payback you can measure now.

## A worked example

Say the oat milk brand runs its referral loop for a month and wins 10 new cafés. It gives a free case to each new café and each café that referred one: 20 cases at £14 is £280. Add about four hours of staff time at £20 an hour, which is £80. That's £360 for 10 cafés, a CAC of £36.

Say an average café spends £60 a week, and after milk and delivery the brand keeps £18 of it. That's about £78 a month in margin (£18 × 52 ÷ 12). Payback is £36 ÷ £78: under a month.

Now say the content loop takes six hours a week, roughly £480 a month in time, and brings in 4 cafés. CAC is £120 and payback is about a month and a half. Both loops pay back, but the referral loop does it faster, so it gets the next hour of attention. The content loop should get cheaper per café as older pieces keep bringing people in, so judge it over several months.

Copy this table into a doc or sheet:

| Loop | Spend (money and time) | New customers | CAC | Monthly margin per customer | Payback in months |
| --- | --- | --- | --- | --- | --- |
| Referral |  |  |  |  |  |
| Content |  |  |  |  |  |
|  |  |  |  |  |  |

## What to do with the answer

- **Short payback, and the cash to spare:** feed the loop with more time or a better reward.
- **Long payback:** fix the weakest step from your loop map before you spend more on it.
- **You can't work it out:** you're not tracking where customers come from. Start there.

## Try this

1. Pick the loop you've been running longest.
2. Add up last month's spend on it, counting time at a fair hourly cost.
3. Count the customers it brought in, and work out CAC.
4. Work out monthly margin per customer, and divide to get payback.
5. Decide whether to feed it, fix it or start tracking it properly, and put a weekly half hour in the diary to update the table.

[Go deeper: the full guide](/products/fit-for-business). Its "Know your numbers" chapter goes further on margin, lifetime value and cash, alongside the CAC and payback you used here.`,
        },
      ],
    },
  ] as SampleModuleCopy[],
};
