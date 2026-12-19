/** ICG's real projects, shown in the bot ("💼 Работы"). Image = the site's own link preview. */
export type Project = {
  id: string;
  emoji: string;
  name: string;
  kind: string;
  /** One line for the list. */
  short: string;
  text: string;
  highlights: string[];
  url: string;
  image: string;
};

/** The studio's own site, shown under the works. */
export const STUDIO_SITE = "https://icg-xi.ru/ru/";

export const PROJECTS: Project[] = [
  {
    id: "pole",
    emoji: "💃",
    name: "Pole Dance Kiseleva",
    kind: "Студия танцев на пилоне · Москва, м. Новогиреево",
    short: "студия pole dance",
    text: "Сайт студии, который хочется листать: экскурсия по залу, неоновая подсветка по щелчку выключателя и калькулятор абонементов. Рейтинг 5,0 и «Хорошее место 2026» на Яндекс Картах видны сразу.",
    highlights: [
      "Виртуальная экскурсия по студии",
      "Тест «Подбор за 30 секунд» — направление под ученицу",
      "Калькулятор абонементов: цена тренировки и выгода",
      "Тренеры, отзывы и онлайн-запись",
    ],
    url: "https://poledance-kiseleva.ru/",
    image: "https://poledance-kiseleva.ru/og.jpg",
  },
  {
    id: "ispana",
    emoji: "🌸",
    name: "ISPANA",
    kind: "Салон красоты · Видное",
    short: "салон красоты",
    text: "Сайт салона: лазерная эпиляция, перманентный макияж, брови и ресницы, косметология и аппаратный массаж. Гость сразу видит работы мастеров, цены и как проходит визит.",
    highlights: ["Услуги и цены по разделам", "Работы, команда и обучение мастеров", "Акции, отзывы гостей и частые вопросы", "Онлайн-запись и карта проезда"],
    url: "https://ispanasalon.ru/",
    image: "https://ispanasalon.ru/og.png?v=10",
  },
  {
    id: "ugrin",
    emoji: "🧠",
    name: "Иван Угрин",
    kind: "Интегральный психолог · Москва и онлайн",
    short: "сайт психолога",
    text: "Тёплый и глубокий сайт психолога с авторским методом «Преображение». Сначала — запросы клиента и принципы работы, затем метод по шагам, форматы и цены.",
    highlights: [
      "Шесть направлений запросов с подробностями",
      "Авторский метод и принципы работы",
      "Очно у м. Таганская и онлайн, пакеты сессий",
      "Отзывы и подкаст «Протри Внутри»",
    ],
    url: "https://ivanugrinpsru.ru/",
    image: "https://ivanugrinpsru.ru/og.jpg",
  },
];

export function projectHost(url: string) {
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}
