export type PolicyName = "privacy" | "terms" | "deleteAccount";

interface PolicyText {
  title: string;
  intro: string;
  sections: Array<{ heading: string; body?: string; items?: string[] }>;
}

export const POLICIES: Record<PolicyName, { en: PolicyText; bn: PolicyText }> = {
  privacy: {
    en: {
      title: "Privacy",
      intro:
        "Think First is a free place to learn programming. This page says what we keep about you, why, and who else sees it.",
      sections: [
        {
          heading: "What we keep",
          items: [
            "Your name, email address and the role on your account.",
            "Profile details and a photo, if you add them.",
            "The code you run or submit, the results, and your answers in lessons and tests.",
            "Your conversations with the AI Helper.",
            "Progress, points, badges, classes, assignments, grades and groups.",
            "Your browser's notification address, if you turn reminders on.",
            "Security records such as sign-in checks and changes made by staff.",
          ],
        },
        {
          heading: "Why we keep it",
          body: "To run your code, choose your next step, show your progress, let your teacher grade your work, and keep accounts safe. We do not sell your data and we do not show ads.",
        },
        {
          heading: "Who else handles it",
          items: [
            "Supabase stores accounts, the database and photos.",
            "Render and Vercel run the website and its server.",
            "OnlineCompiler runs your code. It receives the code and its input.",
            "Google Gemini writes AI Helper replies when the live AI is on. It receives your code, test results and the question you asked.",
            "Sentry may receive technical error reports. We remove names, emails, code and passwords first.",
            "Your browser or phone maker delivers notifications you turned on.",
          ],
        },
        {
          heading: "What other people can see",
          items: [
            "Teachers see your work and progress in the classes you join.",
            "Group members see your name, points, badges and days in a row. They never see your code or email.",
            "You appear in Top Learners only if you turn that on.",
            "Admins can see account and activity records to fix problems and stop abuse.",
          ],
        },
        {
          heading: "Please do not share secrets",
          body: "Do not put passwords, phone numbers or other private details in your code or in messages to the AI Helper, because they leave Think First to be processed.",
        },
        {
          heading: "On your device",
          body: "We store your sign-in, language, theme and lessons you save for offline use. Signing out clears your private data from the device.",
        },
        {
          heading: "Your choices",
          body: "You can change your profile, turn off reminders, hide from Top Learners, leave a group, download a copy of your data, or delete your account at any time. If you are a child, ask a parent or teacher before you sign up.",
        },
      ],
    },
    bn: {
      title: "গোপনীয়তা",
      intro:
        "Think First বিনামূল্যে প্রোগ্রামিং শেখার জায়গা। তোমার কোন তথ্য আমরা রাখি, কেন রাখি, আর কে কে দেখতে পায়, সেটাই এখানে লেখা।",
      sections: [
        {
          heading: "আমরা কী রাখি",
          items: [
            "তোমার নাম, ইমেইল আর অ্যাকাউন্টের ধরন।",
            "প্রোফাইলের তথ্য ও ছবি, যদি তুমি দাও।",
            "তুমি যে কোড চালাও বা জমা দাও, তার ফলাফল, আর লেসন ও টেস্টের উত্তর।",
            "AI সহকারীর সাথে তোমার কথা।",
            "অগ্রগতি, পয়েন্ট, ব্যাজ, ক্লাস, অ্যাসাইনমেন্ট, নম্বর ও দল।",
            "রিমাইন্ডার চালু করলে তোমার ব্রাউজারের নোটিফিকেশন ঠিকানা।",
            "নিরাপত্তার রেকর্ড, যেমন লগইন যাচাই ও অ্যাডমিনের করা পরিবর্তন।",
          ],
        },
        {
          heading: "কেন রাখি",
          body: "তোমার কোড চালাতে, পরের ধাপ বাছতে, অগ্রগতি দেখাতে, শিক্ষককে নম্বর দিতে সাহায্য করতে আর অ্যাকাউন্ট নিরাপদ রাখতে। আমরা তোমার তথ্য বিক্রি করি না, বিজ্ঞাপনও দেখাই না।",
        },
        {
          heading: "আর কার কাছে যায়",
          items: [
            "Supabase অ্যাকাউন্ট, ডেটাবেস ও ছবি রাখে।",
            "Render ও Vercel ওয়েবসাইট আর সার্ভার চালায়।",
            "OnlineCompiler তোমার কোড চালায়। তাই কোড ও ইনপুট তাদের কাছে যায়।",
            "লাইভ AI চালু থাকলে Google Gemini উত্তর লেখে। তোমার কোড, টেস্টের ফল ও প্রশ্ন তাদের কাছে যায়।",
            "Sentry-তে কারিগরি ত্রুটির খবর যেতে পারে। তার আগে নাম, ইমেইল, কোড ও পাসওয়ার্ড বাদ দেওয়া হয়।",
            "নোটিফিকেশন চালু করলে তোমার ব্রাউজার বা ফোন কোম্পানি সেটা পৌঁছে দেয়।",
          ],
        },
        {
          heading: "অন্যরা কী দেখতে পায়",
          items: [
            "যে ক্লাসে যোগ দাও, তার শিক্ষক তোমার কাজ ও অগ্রগতি দেখেন।",
            "দলের সদস্যরা তোমার নাম, পয়েন্ট, ব্যাজ ও টানা দিন দেখে। কোড বা ইমেইল কখনো দেখে না।",
            "তুমি নিজে চালু করলে তবেই সেরা তালিকায় নাম আসে।",
            "সমস্যা ঠিক করতে ও অপব্যবহার থামাতে অ্যাডমিন অ্যাকাউন্ট ও কাজের রেকর্ড দেখতে পারেন।",
          ],
        },
        {
          heading: "গোপন কিছু লিখো না",
          body: "কোডে বা AI সহকারীকে পাসওয়ার্ড, ফোন নম্বর বা ব্যক্তিগত কিছু লিখো না। কারণ এগুলো কাজের জন্য Think First-এর বাইরে যায়।",
        },
        {
          heading: "তোমার ডিভাইসে",
          body: "লগইন, ভাষা, থিম আর অফলাইনের জন্য সেভ করা লেসন তোমার ডিভাইসে থাকে। সাইন আউট করলে ব্যক্তিগত তথ্য মুছে যায়।",
        },
        {
          heading: "তোমার হাতে যা আছে",
          body: "যেকোনো সময় প্রোফাইল বদলাতে, রিমাইন্ডার বন্ধ করতে, সেরা তালিকা থেকে সরে যেতে, দল ছাড়তে, নিজের তথ্য ডাউনলোড করতে বা অ্যাকাউন্ট মুছতে পারো। তুমি ছোট হলে অ্যাকাউন্ট খোলার আগে মা-বাবা বা শিক্ষককে জিজ্ঞেস করো।",
        },
      ],
    },
  },
  terms: {
    en: {
      title: "Terms of use",
      intro: "By using Think First you agree to these simple rules.",
      sections: [
        {
          heading: "Your account",
          body: "Use your own account, give a real email address, and keep your password to yourself.",
        },
        {
          heading: "Be fair",
          items: [
            "Do your own work in assignments and tests. Your teacher's rules come first.",
            "Do not attack, overload or try to break the code runner or the website.",
            "Do not look for other people's data or share it.",
            "Use a kind name for yourself and your group. Staff can remove names, groups or accounts that break these rules.",
          ],
        },
        {
          heading: "Your code",
          body: "Your code stays yours. You let us store and run it so the service works and your teacher can grade it.",
        },
        {
          heading: "Mistakes can happen",
          body: "The AI Helper can be wrong, so check its advice. Think First is free and comes as it is. It can be slow, stop for a while, or lose data, so keep a copy of work that matters to you.",
        },
        {
          heading: "Changes",
          body: "When these rules change, the date at the top changes too.",
        },
      ],
    },
    bn: {
      title: "ব্যবহারের নিয়ম",
      intro: "Think First ব্যবহার করলে এই সহজ নিয়মগুলো মানতে হবে।",
      sections: [
        {
          heading: "তোমার অ্যাকাউন্ট",
          body: "নিজের অ্যাকাউন্ট ব্যবহার করো, আসল ইমেইল দাও, আর পাসওয়ার্ড কাউকে বলো না।",
        },
        {
          heading: "সৎ থাকো",
          items: [
            "অ্যাসাইনমেন্ট ও টেস্ট নিজে করো। শিক্ষকের নিয়ম সবার আগে।",
            "কোড রানার বা ওয়েবসাইট নষ্ট করার, আটকে দেওয়ার বা ভাঙার চেষ্টা কোরো না।",
            "অন্যের তথ্য খুঁজো না, ছড়িও না।",
            "নিজের ও দলের জন্য ভদ্র নাম দাও। নিয়ম ভাঙলে নাম, দল বা অ্যাকাউন্ট সরানো হতে পারে।",
          ],
        },
        {
          heading: "তোমার কোড",
          body: "তোমার কোড তোমারই। সেবা চালাতে আর শিক্ষক যেন নম্বর দিতে পারেন, সেজন্য আমরা কোড রাখি ও চালাই।",
        },
        {
          heading: "ভুল হতে পারে",
          body: "AI সহকারী ভুল বলতে পারে, তাই নিজে যাচাই করো। Think First বিনামূল্যের সেবা। কখনো ধীর হতে পারে, কিছুক্ষণ বন্ধ থাকতে পারে বা তথ্য হারাতে পারে। দরকারি কাজের কপি নিজের কাছে রাখো।",
        },
        {
          heading: "পরিবর্তন",
          body: "নিয়ম বদলালে ওপরের তারিখও বদলাবে।",
        },
      ],
    },
  },
  deleteAccount: {
    en: {
      title: "Delete your account",
      intro: "Students can delete their own account. It takes about a minute.",
      sections: [
        {
          heading: "How to do it",
          items: [
            "Sign in and open Menu, then Me.",
            "Go to Account settings and choose Delete my account.",
            "Type your password to confirm.",
          ],
        },
        {
          heading: "What is deleted",
          body: "Your profile, email, photo, code, AI conversations, lesson progress, points, badges, notifications, submitted assignments and grades. It happens right away and cannot be undone.",
        },
        {
          heading: "What stays",
          body: "One security record that an account was deleted, with its number but no name or email. If you own a group with other members, the group stays and the longest-standing member becomes its owner. Database backups may hold a copy until they are replaced.",
        },
        {
          heading: "Teachers and admins",
          body: "These accounts hold class records for other people, so an admin has to close them.",
        },
      ],
    },
    bn: {
      title: "অ্যাকাউন্ট মুছে ফেলা",
      intro: "ছাত্ররা নিজেই নিজের অ্যাকাউন্ট মুছতে পারে। এক মিনিটের মতো লাগে।",
      sections: [
        {
          heading: "যেভাবে করবে",
          items: [
            "লগইন করে মেনু থেকে “আমি” খোলো।",
            "অ্যাকাউন্ট সেটিংসে গিয়ে “অ্যাকাউন্ট মুছে ফেলো” চাপো।",
            "নিশ্চিত করতে পাসওয়ার্ড লেখো।",
          ],
        },
        {
          heading: "কী কী মুছে যায়",
          body: "প্রোফাইল, ইমেইল, ছবি, কোড, AI-এর সাথে কথা, লেসনের অগ্রগতি, পয়েন্ট, ব্যাজ, নোটিফিকেশন, জমা দেওয়া অ্যাসাইনমেন্ট ও নম্বর। সাথে সাথেই মুছে যায়, আর ফেরানো যায় না।",
        },
        {
          heading: "কী থেকে যায়",
          body: "একটা অ্যাকাউন্ট মোছা হয়েছে, শুধু এই রেকর্ড থাকে। তাতে অ্যাকাউন্টের নম্বর থাকে, নাম বা ইমেইল থাকে না। তোমার দলে অন্য সদস্য থাকলে দলটা থেকে যায়, সবচেয়ে পুরোনো সদস্য মালিক হয়। ডেটাবেসের ব্যাকআপে নতুন ব্যাকআপ না আসা পর্যন্ত একটা কপি থাকতে পারে।",
        },
        {
          heading: "শিক্ষক ও অ্যাডমিন",
          body: "এসব অ্যাকাউন্টে অন্যদের ক্লাসের রেকর্ড থাকে, তাই অ্যাডমিনকে দিয়ে বন্ধ করাতে হয়।",
        },
      ],
    },
  },
};
