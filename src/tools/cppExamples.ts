export type CppExample = {
  id: string;
  name: string;
  icon: string;
  blurb: string;
  stdin: string;
  files: { name: string; content: string }[];
};

export const CPP_EXAMPLES: CppExample[] = [
  {
    id: "hello",
    name: "Hello & cin Input",
    icon: "👋",
    blurb: "Read values from cin and print formatted output.",
    stdin: "Ada\n16\n",
    files: [
      {
        name: "main.cpp",
        content: `#include <iostream>
using namespace std;

int main() {
    char name[32];
    int age;
    cin >> name >> age;

    cout << "Hello, " << name << "!" << endl;
    cout << "In 5 years you will be " << (age + 5) << "." << endl;
    return 0;
}
`,
      },
    ],
  },
  {
    id: "fizzbuzz",
    name: "Loops & FizzBuzz",
    icon: "🔁",
    blurb: "Classic for-loop with if / else-if conditions.",
    stdin: "",
    files: [
      {
        name: "main.cpp",
        content: `#include <iostream>
using namespace std;

int main() {
    for (int i = 1; i <= 20; i++) {
        if (i % 15 == 0) cout << "FizzBuzz";
        else if (i % 3 == 0) cout << "Fizz";
        else if (i % 5 == 0) cout << "Buzz";
        else cout << i;
        cout << (i % 5 == 0 ? "\\n" : "  ");
    }
    return 0;
}
`,
      },
    ],
  },
  {
    id: "sort",
    name: "Arrays & Bubble Sort",
    icon: "📊",
    blurb: "Sort an array in place and print before & after.",
    stdin: "",
    files: [
      {
        name: "main.cpp",
        content: `#include <iostream>
using namespace std;

void printArr(int arr[], int n) {
    for (int i = 0; i < n; i++) {
        cout << arr[i] << (i + 1 < n ? ", " : "\\n");
    }
}

int main() {
    int scores[] = {74, 92, 65, 88, 99, 71, 83};
    int n = 7;

    cout << "Before: ";
    printArr(scores, n);

    for (int i = 0; i < n - 1; i++) {
        for (int j = 0; j < n - i - 1; j++) {
            if (scores[j] > scores[j + 1]) {
                int tmp = scores[j];
                scores[j] = scores[j + 1];
                scores[j + 1] = tmp;
            }
        }
    }

    cout << "Sorted: ";
    printArr(scores, n);
    return 0;
}
`,
      },
    ],
  },
  {
    id: "header",
    name: "Multi-file Header (.h)",
    icon: "🗂️",
    blurb: "Split functions into a helper header and #include it.",
    stdin: "",
    files: [
      {
        name: "main.cpp",
        content: `#include <iostream>
#include "math_helpers.h"
using namespace std;

int main() {
    for (int n = 1; n <= 8; n++) {
        cout << "fib(" << n << ") = " << fib(n)
             << "   |   " << n << "^2 = " << square(n) << endl;
    }
    return 0;
}
`,
      },
      {
        name: "math_helpers.h",
        content: `int square(int x) {
    return x * x;
}

int fib(int n) {
    if (n <= 1) return n;
    return fib(n - 1) + fib(n - 2);
}
`,
      },
    ],
  },
  {
    id: "pointers",
    name: "Pointers & Swap",
    icon: "🎯",
    blurb: "Pass addresses to modify variables in place.",
    stdin: "",
    files: [
      {
        name: "main.cpp",
        content: `#include <iostream>
using namespace std;

void swapValues(int* a, int* b) {
    int temp = *a;
    *a = *b;
    *b = temp;
}

int main() {
    int x = 10, y = 99;
    cout << "Before swap: x = " << x << ", y = " << y << endl;
    swapValues(&x, &y);
    cout << "After swap:  x = " << x << ", y = " << y << endl;
    return 0;
}
`,
      },
    ],
  },
  {
    id: "grades",
    name: "Gradebook & Stats",
    icon: "🎓",
    blurb: "Compute average, min, max & letter grades with <iomanip>.",
    stdin: "",
    files: [
      {
        name: "main.cpp",
        content: `#include <iostream>
#include <iomanip>
using namespace std;

char letterGrade(int s) {
    if (s >= 90) return 'A';
    if (s >= 80) return 'B';
    if (s >= 70) return 'C';
    if (s >= 60) return 'D';
    return 'F';
}

int main() {
    int scores[5] = {94, 82, 97, 76, 89};
    int hi = scores[0], lo = scores[0];
    double sum = 0;

    for (int i = 0; i < 5; i++) {
        cout << "Student " << (i + 1) << ": " << scores[i]
             << " (" << letterGrade(scores[i]) << ")" << endl;
        if (scores[i] > hi) hi = scores[i];
        if (scores[i] < lo) lo = scores[i];
        sum += scores[i];
    }

    cout << fixed << setprecision(1);
    cout << "Average: " << (sum / 5.0)
         << " | High: " << hi << " | Low: " << lo << endl;
    return 0;
}
`,
      },
    ],
  },
];

export type CppCheatGroup = { title: string; items: { note: string; code: string }[] };

export const CPP_CHEATSHEET: CppCheatGroup[] = [
  {
    title: "Input & Output",
    items: [
      { note: "Print text & newline", code: 'cout << "Hello!" << endl;' },
      { note: "Read from cin", code: "int n;\ncin >> n;" },
      { note: "Read a word (char[])", code: "char name[32];\ncin >> name;\ncout << name << endl;" },
      { note: "2 decimal places", code: "#include <iomanip>\ncout << fixed << setprecision(2) << 3.14159;" },
    ],
  },
  {
    title: "Control Flow",
    items: [
      { note: "If / else if / else", code: 'if (score >= 90) {\n    cout << "A";\n} else if (score >= 70) {\n    cout << "B";\n} else {\n    cout << "Keep going";\n}' },
      { note: "For loop", code: "for (int i = 0; i < 5; i++) {\n    cout << i << endl;\n}" },
      { note: "While loop", code: "int n = 5;\nwhile (n > 0) {\n    cout << n-- << endl;\n}" },
    ],
  },
  {
    title: "Functions & Arrays",
    items: [
      { note: "Function returning int", code: "int add(int a, int b) {\n    return a + b;\n}" },
      { note: "Fixed-size array", code: "int nums[4] = {2, 4, 6, 8};\ncout << nums[0] << endl;" },
      { note: "Math helpers", code: "#include <cmath>\ncout << sqrt(25) << \" \" << pow(2, 8);" },
    ],
  },
  {
    title: "Pointers & Strings",
    items: [
      { note: "Pointer dereference", code: "int x = 42;\nint* p = &x;\n*p = 100;" },
      { note: "C-string length", code: '#include <cstring>\nchar s[] = "hello";\ncout << strlen(s) << endl;' },
    ],
  },
];
