import { LANGUAGE_NAMES, matchOption, toDigits, toEmail, toNumber, toTime } from "./dictation";

test("digits: spoken, written, doubled and in native scripts", () => {
  expect(toDigits("98450 12345")).toBe("9845012345");
  expect(toDigits("nine eight four five zero one two three four five")).toBe("9845012345");
  expect(toDigits("double four seven")).toBe("447");
  expect(toDigits("१२३४५६")).toBe("123456");
  expect(toDigits("ek do teen")).toBe("123");
  expect(toDigits("hello")).toBeNull();
});

test("numbers: digits or English words, first number wins", () => {
  expect(toNumber("68")).toBe("68");
  expect(toNumber("sixty eight")).toBe("68");
  expect(toNumber("day 3")).toBe("3");
  expect(toNumber("he is seventy years old")).toBe("70");
  expect(toNumber("६८")).toBe("68");
  expect(toNumber("not sure")).toBeNull();
});

test("email: at and dot are spoken out", () => {
  expect(toEmail("Priya at hospital dot in")).toBe("priya@hospital.in");
  expect(toEmail("priya underscore s at the rate city eye dot com")).toBe("priya_s@cityeye.com");
  expect(toEmail("priya@hospital.in.")).toBe("priya@hospital.in");
  expect(toEmail("priya hospital")).toBeNull();
});

test("time: am, pm, words and 24-hour", () => {
  expect(toTime("8 pm")).toBe("20:00");
  expect(toTime("9 in the morning")).toBe("09:00");
  expect(toTime("8:30 p.m.")).toBe("20:30");
  expect(toTime("half past seven in the evening")).toBe("19:30");
  expect(toTime("twenty thirty")).toBe("20:30");
  expect(toTime("12 am")).toBe("00:00");
  expect(toTime("noon")).toBe("12:00");
  expect(toTime("whenever")).toBeNull();
  expect(toTime("31 pm")).toBeNull();
});

test("options: names, phrases and other scripts; ties and misses give null", () => {
  const sides = [
    { value: "right", labels: ["right"] },
    { value: "left", labels: ["left"] },
    { value: "both", labels: ["both", "both eyes"] },
  ];
  expect(matchOption("the right eye", sides)).toBe("right");
  expect(matchOption("Both eyes", sides)).toBe("both");
  expect(matchOption("left and right", sides)).toBeNull();
  expect(matchOption("tomorrow", sides)).toBeNull();

  const langs = Object.entries(LANGUAGE_NAMES).map(([value, labels]) => ({ value, labels }));
  expect(matchOption("Kannada", langs)).toBe("kn");
  expect(matchOption("ಹಿಂದಿ", langs)).toBe("hi");
  expect(matchOption("in Tamil please", langs)).toBe("ta");

  const templates = [
    { value: "t1", labels: ["Cataract surgery"] },
    { value: "t2", labels: ["C-section"] },
  ];
  expect(matchOption("cataract", templates)).toBe("t1");
  expect(matchOption("c section", templates)).toBe("t2");
});
