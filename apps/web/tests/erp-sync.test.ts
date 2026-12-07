import { describe, expect, it } from "vitest";
import { centerFor, diffStudent, fromAdmission, isSkip, phone10 } from "@/lib/erp-sync";

const adm = (over: Record<string, unknown> = {}) => ({
  status: "ACTIVE",
  rollNumber: "111260042",
  studentName: "Riya Patil",
  centerId: "UN_COLLEGE",
  phone: "9876500001",
  parentPhone: "+91 98765 00002",
  fatherName: "Sunil Patil",
  motherName: "Asha Patil",
  dob: "2009-04-12",
  gender: "Female",
  address: "Flat 4, Gangapur Rd",
  city: "Nashik",
  pincode: "422013",
  program: "JEE 2-Year",
  batchName: "JEE A",
  ...over,
});

describe("phone10", () => {
  it("keeps the last 10 digits of an Indian mobile", () => {
    expect(phone10("+91 98765 00002")).toBe("9876500002");
    expect(phone10("09876500002")).toBe("9876500002");
    expect(phone10("12345")).toBe("");
    expect(phone10(undefined)).toBe("");
  });
});

describe("centerFor", () => {
  it("reads the centre from the roll prefix", () => {
    expect(centerFor("111260001", "")).toBe("College Road");
    expect(centerFor("110260001", "UN_COLLEGE")).toBe("Nashik Road");
  });
  it("leaves Prayas out", () => {
    expect(centerFor("112260001", "PRAYAS")).toBeNull();
    expect(centerFor("4821", "PRAYAS")).toBeNull();
  });
  it("uses the admission centre for old-style roll numbers", () => {
    expect(centerFor("4821", "UN_NASHIK_RD")).toBe("Nashik Road");
    expect(centerFor("4821", "UN_COLLEGE")).toBe("College Road");
  });
});

describe("fromAdmission", () => {
  it("maps a finalised admission to a KAP Connect student", () => {
    const s = fromAdmission("ADM-1", adm());
    expect(isSkip(s)).toBe(false);
    expect(s).toMatchObject({
      admissionId: "ADM-1",
      enrollmentNo: "111260042",
      name: "Riya Patil",
      center: "College Road",
      batch: "JEE A",
      parentPhone: "9876500002",
      parentName: "Sunil Patil",
      studentPhone: "9876500001",
      course: "JEE 2-Year",
      dob: "2009-04-12",
      address: "Flat 4, Gangapur Rd, Nashik, 422013",
    });
  });

  it("prefers the batch the Manager assigned", () => {
    const s = fromAdmission("ADM-1", adm({ batchAssigned: "JEE B" }));
    expect(!isSkip(s) && s.batch).toBe("JEE B");
  });

  it("falls back to fatherPhone, then the student phone, for the parent login", () => {
    const a = fromAdmission("A", adm({ parentPhone: "", fatherPhone: "9000000001" }));
    expect(!isSkip(a) && a.parentPhone).toBe("9000000001");
    const b = fromAdmission("B", adm({ parentPhone: "" }));
    expect(!isSkip(b) && b.parentPhone).toBe("9876500001");
  });

  it("skips admissions that are not enrolled students", () => {
    expect(fromAdmission("A", adm({ status: "PENDING_APPROVAL" }))).toMatchObject({ reason: "status PENDING_APPROVAL" });
    expect(fromAdmission("A", adm({ status: "REFUNDED" }))).toMatchObject({ reason: "status REFUNDED" });
    expect(fromAdmission("A", adm({ rollNumber: "" }))).toMatchObject({ reason: "no roll number yet" });
    expect(fromAdmission("A", adm({ rollNumber: "112260001", centerId: "PRAYAS" }))).toMatchObject({ reason: "not a College Road or Nashik Road student" });
    expect(fromAdmission("A", adm({ phone: "", parentPhone: "123" }))).toMatchObject({ reason: "no valid parent phone" });
  });

  it("accepts COMPLETED (fully paid) admissions and Firestore timestamps for DOB", () => {
    const s = fromAdmission("A", adm({ status: "COMPLETED", dob: { seconds: Date.UTC(2009, 3, 12, 6) / 1000 } }));
    expect(!isSkip(s) && s.dob).toBe("2009-04-12");
  });
});

describe("diffStudent", () => {
  const erp = fromAdmission("ADM-1", adm());
  if (isSkip(erp)) throw new Error("fixture");
  const cur = {
    id: "s1", enrollmentNo: "111260042", batch: "JEE A", erpAdmissionId: "ADM-1",
    name: "Riya Patil", center: "College Road", fatherName: "Sunil Patil", motherName: "Asha Patil",
    studentPhone: "9876500001", dob: "2009-04-12", gender: "Female",
    address: "Flat 4, Gangapur Rd, Nashik, 422013", course: "JEE 2-Year",
  };

  it("is empty when nothing changed", () => {
    expect(diffStudent(cur, erp, "JEE A")).toEqual({});
  });

  it("keeps the KAP Connect batch of an existing student and links the admission", () => {
    expect(diffStudent({ ...cur, erpAdmissionId: null }, erp, "JEE B")).toEqual({ erpAdmissionId: "ADM-1" });
  });

  it("uses the ERP batch only when the student has none", () => {
    expect(diffStudent({ ...cur, batch: "" }, erp, "JEE B")).toEqual({ batch: "JEE B" });
  });

  it("never blanks a value an admin typed", () => {
    const noMother = { ...erp, motherName: null };
    expect(diffStudent(cur, noMother, "JEE A")).toEqual({});
    expect(diffStudent(cur, erp, "")).toEqual({});
  });
});

describe("course names", () => {
  it("uses the fee structure's name for a key, and tidies an unknown key", async () => {
    const { courseName } = await import("@/lib/erp");
    const names = new Map([["JEE_2Y", "JEE 2 Year"]]);
    expect(courseName("JEE_2Y", names)).toBe("JEE 2 Year");
    expect(courseName("NEET_1Y", names)).toBe("NEET 1Y");
    expect(courseName("JEE 2-Year", names)).toBe("JEE 2-Year");
    expect(courseName("", names)).toBeNull();
    const s = fromAdmission("A", adm({ program: "JEE_2Y" }), names);
    expect(!isSkip(s) && s.course).toBe("JEE 2 Year");
  });
});
